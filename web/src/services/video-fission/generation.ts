import { nanoid } from "nanoid";

import { videoSizeForSource } from "@/lib/video-fission/plan";
import { clampVideoSecondsForProfile, getVideoModelProfile } from "@/lib/video-model-profile";
import { createVideoGenerationTask, isRetryableVideoPollingError, pollVideoGenerationTask, storeGeneratedVideo, type VideoGenerationTask } from "@/services/api/video";
import { prepareReferenceImagesForRequest } from "@/services/image-storage";
import { modelOptionName, videoCapabilityOf, type AiConfig } from "@/stores/use-config-store";
import type { ReferenceImage } from "@/types/image";
import type { ReferenceVideo } from "@/types/media";
import type { VideoFissionAsset, VideoFissionProject, VideoFissionShot } from "@/types/video-fission";

export type ShotGenerationStatus = "queued" | "generating" | "downloading";

function toReferenceImage(asset: VideoFissionAsset): ReferenceImage {
    return { id: asset.id, name: asset.name, type: asset.mimeType, dataUrl: asset.url, url: asset.url, storageKey: asset.storageKey, width: asset.width, height: asset.height, bytes: asset.bytes };
}

function toReferenceVideo(asset: VideoFissionAsset): ReferenceVideo {
    return { id: asset.id, name: asset.name, type: asset.mimeType, url: asset.url, storageKey: asset.storageKey, width: asset.width, height: asset.height, durationMs: asset.durationMs, bytes: asset.bytes };
}

function wait(ms: number, signal?: AbortSignal) {
    return new Promise<void>((resolve, reject) => {
        if (signal?.aborted) {
            reject(new DOMException("任务已取消", "AbortError"));
            return;
        }
        const timer = window.setTimeout(() => {
            signal?.removeEventListener("abort", abort);
            resolve();
        }, ms);
        const abort = () => {
            window.clearTimeout(timer);
            reject(new DOMException("任务已取消", "AbortError"));
        };
        signal?.addEventListener("abort", abort, { once: true });
    });
}

async function pollAndStore(input: {
    config: AiConfig;
    task: VideoGenerationTask;
    shot: VideoFissionShot;
    signal?: AbortSignal;
    onStatus?: (status: ShotGenerationStatus, task?: VideoGenerationTask) => void;
}): Promise<VideoFissionAsset> {
    const deadline = Date.now() + 45 * 60_000;
    let consecutiveErrors = 0;
    while (Date.now() < deadline) {
        if (input.signal?.aborted) throw new DOMException("任务已取消", "AbortError");
        try {
            const state = await pollVideoGenerationTask(input.config, input.task, { signal: input.signal });
            consecutiveErrors = 0;
            if (state.status === "completed") {
                input.onStatus?.("downloading", input.task);
                const uploaded = await storeGeneratedVideo(state.result);
                return {
                    id: nanoid(),
                    kind: "generated_video",
                    name: `镜头 ${input.shot.index} 生成视频`,
                    mimeType: uploaded.mimeType || "video/mp4",
                    url: uploaded.url,
                    storageKey: uploaded.storageKey,
                    width: uploaded.width,
                    height: uploaded.height,
                    durationMs: uploaded.durationMs,
                    bytes: uploaded.bytes,
                    createdAt: Date.now(),
                };
            }
            if (state.status === "failed") throw new Error(state.error || "视频生成失败");
        } catch (error) {
            if (input.signal?.aborted) throw error;
            if (!isRetryableVideoPollingError(error) || consecutiveErrors >= 4) throw error;
            consecutiveErrors += 1;
        }
        await wait(5_000, input.signal);
    }
    throw new Error("视频生成超时，请稍后重试");
}

function videoGenerationConfig(config: AiConfig, project: VideoFissionProject, shot: VideoFissionShot, mode: string) {
    const model = project.videoModel || config.videoModel || config.model;
    const profile = getVideoModelProfile(modelOptionName(model), videoCapabilityOf(config, model));
    const seconds = clampVideoSecondsForProfile(String(Math.max(1, Math.round(shot.duration))), profile);
    return {
        model,
        profile,
        generationConfig: {
            ...config,
            model,
            videoModel: model,
            videoSeconds: seconds,
            videoDurationAuto: false,
            videoMode: mode,
            size: videoSizeForSource(project.sourceVideo?.width || 9, project.sourceVideo?.height || 16),
        } satisfies AiConfig,
    };
}

export async function generateVideoFissionShot(input: {
    config: AiConfig;
    project: VideoFissionProject;
    shot: VideoFissionShot;
    signal?: AbortSignal;
    onStatus?: (status: ShotGenerationStatus, task?: VideoGenerationTask) => void;
}): Promise<{ asset: VideoFissionAsset; task: VideoGenerationTask }> {
    const { project, shot } = input;
    if (!project.productImages.length) throw new Error("请先上传至少一张商品图");
    const keyframe = shot.keyframeAssetId ? project.keyframes.find((asset) => asset.id === shot.keyframeAssetId) : undefined;
    const model = project.videoModel || input.config.videoModel || input.config.model;
    if (!model) throw new Error("后台创作分组还没有配置视频模型");
    const profile = getVideoModelProfile(modelOptionName(model), videoCapabilityOf(input.config, model));
    const useKeyframeFirst = Boolean(keyframe && profile.modes.includes("image-to-video"));
    const maxImages = Math.max(1, Math.min(profile.slots.reference_image || profile.maxImages || 1, project.productImages.length + (keyframe ? 1 : 0), 4));
    const referenceAssets = useKeyframeFirst && keyframe ? [keyframe] : [...(keyframe ? [keyframe] : []), ...project.productImages].slice(0, maxImages);
    const references = await prepareReferenceImagesForRequest(referenceAssets.map(toReferenceImage));
    const sourceIsSafe = Boolean(project.sourceVideo && (project.sourceVideo.durationMs || 0) <= 15_000 && (project.sourceVideo.bytes || 0) <= 40 * 1024 * 1024);
    const canUseSourceVideo = Boolean(sourceIsSafe && profile.maxVideos > 0);
    const mode = useKeyframeFirst
        ? "image-to-video"
        : canUseSourceVideo && profile.modes.includes("reference-video")
        ? "reference-video"
        : references.length && profile.modes.includes("reference-images")
            ? "reference-images"
            : references.length === 1 && profile.modes.includes("image-to-video")
                ? "image-to-video"
                : "text-to-video";
    const { generationConfig } = videoGenerationConfig(input.config, project, shot, mode);
    const prompt = [
        `为商品“${project.brief.productName || "当前商品"}”生成第 ${shot.index} 镜。`,
        `画面内容：${shot.description}`,
        `原片参考镜头：${(shot.sourceStart ?? shot.start).toFixed(1)}s - ${((shot.sourceStart ?? shot.start) + shot.duration).toFixed(1)}s，请保留相似的构图、运动方向和节奏。`,
        keyframe ? "第一张参考图是本镜AI关键帧，请以它作为起始画面。" : "",
        `屏幕文案（不要生成在画面中，后期叠加）：${shot.onScreenText || "无"}`,
        `旁白参考（不要生成字幕）：${shot.voiceover || "无"}`,
        "商品外观、颜色、包装和 Logo 必须严格参考商品图，不要重新设计商品。",
        "画面不要出现新增文字、数字、价格、徽标、水印或 UI；不要改变商品比例。",
        shot.prompt,
        `负面约束：${shot.negativePrompt}`,
    ].filter(Boolean).join("\n");
    input.onStatus?.("queued");
    const task = await createVideoGenerationTask(generationConfig, prompt, references, {
        videos: canUseSourceVideo && project.sourceVideo ? [toReferenceVideo(project.sourceVideo)] : [],
        signal: input.signal,
    });
    input.onStatus?.("generating", task);
    return { task, asset: await pollAndStore({ config: generationConfig, task, shot, signal: input.signal, onStatus: input.onStatus }) };
}

export async function resumeVideoFissionShotTask(input: {
    config: AiConfig;
    project: VideoFissionProject;
    shot: VideoFissionShot;
    task: VideoGenerationTask;
    signal?: AbortSignal;
    onStatus?: (status: ShotGenerationStatus, task?: VideoGenerationTask) => void;
}): Promise<VideoFissionAsset> {
    const model = input.task.model || input.project.videoModel || input.config.videoModel || input.config.model;
    const generationConfig: AiConfig = { ...input.config, model, videoModel: model };
    input.onStatus?.("generating", input.task);
    return pollAndStore({ config: generationConfig, task: input.task, shot: input.shot, signal: input.signal, onStatus: input.onStatus });
}



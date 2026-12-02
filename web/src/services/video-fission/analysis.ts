import { nanoid } from "nanoid";

import { buildUniformShotPlan, shotPlanFromCuts, type PlannedShot } from "@/lib/video-fission/plan";
import { uploadMediaFile } from "@/services/file-storage";
import type { VideoFissionAnalysis, VideoFissionAsset } from "@/types/video-fission";

type VideoMetadata = { durationMs: number; width: number; height: number };

export type VideoAnalysisResult = {
    analysis: VideoFissionAnalysis;
    frames: VideoFissionAsset[];
    plan: PlannedShot[];
};

function waitForEvent(target: EventTarget, event: string, timeoutMs: number) {
    return new Promise<void>((resolve, reject) => {
        const timer = window.setTimeout(() => {
            cleanup();
            reject(new Error(`等待视频事件 ${event} 超时`));
        }, timeoutMs);
        const onEvent = () => {
            cleanup();
            resolve();
        };
        const onError = () => {
            cleanup();
            reject(new Error("无法解码视频"));
        };
        const cleanup = () => {
            window.clearTimeout(timer);
            target.removeEventListener(event, onEvent);
            target.removeEventListener("error", onError);
        };
        target.addEventListener(event, onEvent, { once: true });
        target.addEventListener("error", onError, { once: true });
    });
}

function videoElement(url: string) {
    const video = document.createElement("video");
    video.src = url;
    video.crossOrigin = "anonymous";
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    video.style.position = "fixed";
    video.style.left = "-99999px";
    video.style.top = "-99999px";
    video.style.width = "1px";
    video.style.height = "1px";
    video.style.opacity = "0";
    video.style.pointerEvents = "none";
    document.body.appendChild(video);
    return video;
}

async function readMetadata(video: HTMLVideoElement): Promise<VideoMetadata> {
    if (video.readyState < 1) await waitForEvent(video, "loadedmetadata", 30_000);
    const durationMs = Math.round((video.duration || 0) * 1000);
    if (!Number.isFinite(durationMs) || durationMs <= 0) throw new Error("无法读取视频时长");
    return { durationMs, width: video.videoWidth || 720, height: video.videoHeight || 1280 };
}

async function seekTo(video: HTMLVideoElement, timeSec: number) {
    const target = Math.max(0, Math.min(Math.max(0, video.duration - 0.05), timeSec));
    if (Math.abs(video.currentTime - target) < 0.03 && video.readyState >= 2) return;
    const seeked = waitForEvent(video, "seeked", 8_000);
    video.currentTime = target;
    await seeked;
}

function frameDiff(previous: Uint8ClampedArray | null, next: Uint8ClampedArray) {
    if (!previous || previous.length !== next.length) return 0;
    let difference = 0;
    for (let index = 0; index < next.length; index += 4) {
        const previousGray = previous[index] * 0.299 + previous[index + 1] * 0.587 + previous[index + 2] * 0.114;
        const nextGray = next[index] * 0.299 + next[index + 1] * 0.587 + next[index + 2] * 0.114;
        difference += Math.abs(nextGray - previousGray);
    }
    return difference / Math.max(1, next.length / 4) / 255;
}

async function detectCuts(video: HTMLVideoElement, durationMs: number, onProgress?: (progress: number, label: string) => void) {
    const durationSec = durationMs / 1000;
    const sampleCount = Math.max(8, Math.min(60, Math.ceil(durationSec)));
    const interval = durationSec / sampleCount;
    const canvas = document.createElement("canvas");
    canvas.width = 48;
    canvas.height = 27;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("无法创建视频分析画布");
    let previous: Uint8ClampedArray | null = null;
    const cuts: number[] = [];
    let lastCut = 0;
    for (let index = 1; index < sampleCount; index += 1) {
        const time = Math.min(durationSec - 0.05, index * interval);
        await seekTo(video, time);
        context.drawImage(video, 0, 0, canvas.width, canvas.height);
        const next = context.getImageData(0, 0, canvas.width, canvas.height).data;
        const difference = frameDiff(previous, next);
        if (difference > 0.155 && time - lastCut >= 1.1) {
            cuts.push(Number(time.toFixed(2)));
            lastCut = time;
        }
        previous = next;
        onProgress?.(10 + Math.round((index / sampleCount) * 55), `正在识别镜头 ${index}/${sampleCount}`);
    }
    return cuts;
}

async function captureFrame(video: HTMLVideoElement, timeSec: number, maxEdge = 768) {
    await seekTo(video, timeSec);
    const sourceWidth = video.videoWidth || 720;
    const sourceHeight = video.videoHeight || 1280;
    const scale = Math.min(1, maxEdge / Math.max(sourceWidth, sourceHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(sourceWidth * scale));
    canvas.height = Math.max(1, Math.round(sourceHeight * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("无法创建抽帧画布");
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    return new Promise<Blob>((resolve, reject) => {
        canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("抽帧失败")), "image/jpeg", 0.84);
    });
}

export async function analyzeSourceVideo(
    source: VideoFissionAsset,
    onProgress?: (progress: number, label: string) => void,
): Promise<VideoAnalysisResult> {
    const video = videoElement(source.url);
    try {
        onProgress?.(5, "正在读取视频信息");
        const metadata = await readMetadata(video);
        const cuts = await detectCuts(video, metadata.durationMs, onProgress);
        const plan = cuts.length
            ? shotPlanFromCuts(cuts, metadata.durationMs / 1000, { minShotSec: 1.1, maxShots: 8 })
            : buildUniformShotPlan(metadata.durationMs / 1000, 6);
        if (!plan.length) throw new Error("没有识别到可用的镜头");
        const frames: VideoFissionAsset[] = [];
        for (let index = 0; index < plan.length; index += 1) {
            const shot = plan[index];
            const middle = shot.start + shot.duration / 2;
            const blob = await captureFrame(video, middle);
            const uploaded = await uploadMediaFile(blob, "fission-frame");
            frames.push({
                id: nanoid(),
                kind: "frame",
                name: `镜头 ${shot.index} 参考帧`,
                mimeType: blob.type || "image/jpeg",
                url: uploaded.url,
                storageKey: uploaded.storageKey,
                width: uploaded.width,
                height: uploaded.height,
                bytes: uploaded.bytes,
                createdAt: Date.now(),
            });
            onProgress?.(70 + Math.round(((index + 1) / plan.length) * 25), `正在提取参考帧 ${index + 1}/${plan.length}`);
        }
        return {
            plan,
            frames,
            analysis: {
                durationMs: metadata.durationMs,
                width: metadata.width,
                height: metadata.height,
                shotCount: plan.length,
                sourceShots: plan,
                summary: cuts.length
                    ? `检测到 ${cuts.length} 个画面切点，整理为 ${plan.length} 个可编辑镜头。`
                    : `未检测到稳定切点，已按原片时长拆成 ${plan.length} 个等长镜头。`,
            },
        };
    } finally {
        video.pause();
        video.removeAttribute("src");
        video.load();
        video.remove();
    }
}


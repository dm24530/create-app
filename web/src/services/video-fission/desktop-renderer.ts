import { nanoid } from "nanoid";

import { buildAssSubtitles, buildSubtitleCues } from "@/lib/video-fission/audio";
import { getMediaBlob, uploadMediaFile } from "@/services/file-storage";
import type { VideoFissionAsset, VideoFissionProject } from "@/types/video-fission";

type DesktopRenderResult = {
    data: ArrayBuffer | Uint8Array;
    mimeType: string;
    filename?: string;
    durationMs?: number;
    width?: number;
    height?: number;
    bytes?: number;
};

type DesktopVideoFissionBridge = {
    renderVideoFission?: (payload: Record<string, unknown>) => Promise<DesktopRenderResult>;
};

export function desktopVideoFissionRendererAvailable() {
    return Boolean((window as Window & { createDesktop?: DesktopVideoFissionBridge }).createDesktop?.renderVideoFission);
}

async function assetBlob(asset?: VideoFissionAsset) {
    if (!asset) return undefined;
    if (asset.storageKey) {
        const stored = await getMediaBlob(asset.storageKey);
        if (stored) return stored;
    }
    if (!asset.url) return undefined;
    const response = await fetch(asset.url);
    if (!response.ok) throw new Error(`无法读取素材：${asset.name}`);
    return response.blob();
}

export async function renderVideoFissionWithDesktop(input: {
    project: VideoFissionProject;
    onProgress?: (percent: number, label: string) => void;
}): Promise<VideoFissionAsset> {
    const bridge = (window as Window & { createDesktop?: DesktopVideoFissionBridge }).createDesktop;
    if (!bridge?.renderVideoFission) throw new Error("桌面 FFmpeg 渲染器不可用");
    const project = input.project;
    if (!project.designDoc?.shots.length) throw new Error("请先生成设计文档");
    if (!project.sourceVideo) throw new Error("缺少参考视频");
    const generated = new Map(project.generatedVideos.map((asset) => [asset.id, asset]));
    const voiceovers = new Map(project.voiceovers.map((asset) => [asset.id, asset]));
    const settings = project.renderSettings;
    const dimensions = settings.aspect === "16:9"
        ? { width: 1920, height: 1080 }
        : settings.aspect === "1:1"
            ? { width: 1080, height: 1080 }
            : { width: 1080, height: 1920 };
    const resolutionScale = settings.resolution === "720p" ? 2 / 3 : 1;
    const width = Math.round(dimensions.width * resolutionScale);
    const height = Math.round(dimensions.height * resolutionScale);
    const segments = [];
    for (let index = 0; index < project.designDoc.shots.length; index += 1) {
        const shot = project.designDoc.shots[index];
        input.onProgress?.(5 + Math.round((index / project.designDoc.shots.length) * 25), `读取镜头 ${index + 1}/${project.designDoc.shots.length}`);
        const generatedAsset = shot.generatedAssetId ? generated.get(shot.generatedAssetId) : undefined;
        const asset = generatedAsset || project.sourceVideo;
        const blob = await assetBlob(asset);
        if (!blob) throw new Error(`第 ${shot.index} 镜素材读取失败`);
        segments.push({
            data: new Uint8Array(await blob.arrayBuffer()),
            startSec: generatedAsset ? 0 : (shot.sourceStart ?? shot.start),
            durationSec: Math.max(0.2, shot.duration),
            sourceDurationSec: Math.max(0.2, generatedAsset ? (generatedAsset.durationMs || shot.duration * 1000) / 1000 : (project.sourceVideo?.durationMs || shot.duration * 1000) / 1000 - (shot.sourceStart ?? shot.start)),
        });
    }
    input.onProgress?.(35, "准备旁白与字幕");
    const voiceoverPayload = [];
    for (const shot of project.designDoc.shots) {
        const asset = shot.voiceoverAssetId ? voiceovers.get(shot.voiceoverAssetId) : undefined;
        const blob = await assetBlob(asset);
        if (!blob) continue;
        voiceoverPayload.push({
            data: new Uint8Array(await blob.arrayBuffer()),
            startMs: Math.round(shot.start * 1000),
        });
    }
    const bgmBlob = project.audioSettings.bgmAssetId ? await assetBlob(project.bgm) : undefined;
    const subtitleCues = project.audioSettings.subtitleEnabled ? buildSubtitleCues(project, project.designDoc.shots) : [];
    const ass = buildAssSubtitles(subtitleCues, { width, height });
    input.onProgress?.(45, "FFmpeg 正在渲染 MP4");
    const result = await bridge.renderVideoFission({
        width,
        height,
        fps: settings.fps,
        transition: settings.transition,
        endCardEnabled: settings.endCardEnabled,
        endCardText: settings.endCardText,
        aigcDisclosure: settings.aigcDisclosure,
        filename: `${project.name}-${Date.now()}.mp4`,
        segments,
        voiceovers: voiceoverPayload,
        bgm: bgmBlob ? {
            data: new Uint8Array(await bgmBlob.arrayBuffer()),
            volume: project.audioSettings.bgmVolume,
            fadeInSec: project.audioSettings.bgmFadeInSec,
            fadeOutSec: project.audioSettings.bgmFadeOutSec,
            loop: project.audioSettings.bgmLoop,
        } : undefined,
        ass,
    });
    input.onProgress?.(92, "保存 MP4");
    const sourceBytes = result.data instanceof Uint8Array ? result.data : new Uint8Array(result.data);
    const data = new Uint8Array(sourceBytes.byteLength);
    data.set(sourceBytes);
    const blob = new Blob([data.buffer], { type: result.mimeType || "video/mp4" });
    const uploaded = await uploadMediaFile(blob, "fission-output-mp4");
    return {
        id: nanoid(),
        kind: "output_video",
        name: result.filename || `${project.name}.mp4`,
        mimeType: "video/mp4",
        url: uploaded.url,
        storageKey: uploaded.storageKey,
        width: result.width || width,
        height: result.height || height,
        durationMs: result.durationMs || uploaded.durationMs,
        bytes: result.bytes || uploaded.bytes,
        createdAt: Date.now(),
    };
}





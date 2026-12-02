import { nanoid } from "nanoid";

import { uploadMediaFile } from "@/services/file-storage";
import type { VideoFissionAsset, VideoFissionProject, VideoFissionShot } from "@/types/video-fission";

type Segment = {
    shot: VideoFissionShot;
    url: string;
    start: number;
    duration: number;
};

function waitForMetadata(video: HTMLVideoElement) {
    if (video.readyState >= 1) return Promise.resolve();
    return new Promise<void>((resolve, reject) => {
        const timer = window.setTimeout(() => reject(new Error("视频加载超时")), 20_000);
        const done = () => {
            window.clearTimeout(timer);
            resolve();
        };
        const fail = () => {
            window.clearTimeout(timer);
            reject(new Error("视频加载失败"));
        };
        video.addEventListener("loadedmetadata", done, { once: true });
        video.addEventListener("error", fail, { once: true });
    });
}

async function seekVideo(video: HTMLVideoElement, timeSec: number) {
    const target = Math.max(0, Math.min(Math.max(0, video.duration - 0.03), timeSec));
    if (Math.abs(video.currentTime - target) < 0.03 && video.readyState >= 2) return;
    await new Promise<void>((resolve, reject) => {
        const timer = window.setTimeout(() => reject(new Error("视频定位超时")), 8_000);
        const done = () => {
            window.clearTimeout(timer);
            resolve();
        };
        video.addEventListener("seeked", done, { once: true });
        video.currentTime = target;
    });
}

function drawCover(context: CanvasRenderingContext2D, video: HTMLVideoElement, width: number, height: number) {
    const sourceWidth = video.videoWidth || width;
    const sourceHeight = video.videoHeight || height;
    const scale = Math.max(width / sourceWidth, height / sourceHeight);
    const drawWidth = sourceWidth * scale;
    const drawHeight = sourceHeight * scale;
    context.drawImage(video, (width - drawWidth) / 2, (height - drawHeight) / 2, drawWidth, drawHeight);
}

function roundedRect(context: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, radius: number) {
    const r = Math.min(radius, width / 2, height / 2);
    context.beginPath();
    context.moveTo(x + r, y);
    context.arcTo(x + width, y, x + width, y + height, r);
    context.arcTo(x + width, y + height, x, y + height, r);
    context.arcTo(x, y + height, x, y, r);
    context.arcTo(x, y, x + width, y, r);
    context.closePath();
}

function drawDisclosure(context: CanvasRenderingContext2D, width: number) {
    context.font = `600 ${Math.max(12, Math.round(width * 0.02))}px "Microsoft YaHei", sans-serif`;
    const text = "AI 生成";
    const textWidth = context.measureText(text).width;
    context.fillStyle = "rgba(0, 0, 0, 0.45)";
    context.fillRect(width - textWidth - 34, 18, textWidth + 20, 30);
    context.fillStyle = "rgba(255, 255, 255, 0.8)";
    context.textAlign = "left";
    context.textBaseline = "middle";
    context.fillText(text, width - textWidth - 24, 33);
}

function drawTextOverlay(context: CanvasRenderingContext2D, text: string, width: number, height: number) {
    const value = text.trim();
    if (!value) return;
    const fontSize = Math.max(24, Math.round(width * 0.042));
    const paddingX = Math.round(width * 0.045);
    const maxTextWidth = width - paddingX * 2 - 24;
    context.font = `700 ${fontSize}px "Microsoft YaHei", "PingFang SC", sans-serif`;
    const characters = Array.from(value);
    const lines: string[] = [];
    let current = "";
    for (const character of characters) {
        const candidate = current + character;
        if (context.measureText(candidate).width > maxTextWidth && current) {
            lines.push(current);
            current = character;
        } else {
            current = candidate;
        }
        if (lines.length >= 2) break;
    }
    if (current && lines.length < 2) lines.push(current);
    if (lines.length === 2 && characters.join("") !== lines.join("")) {
        while (lines[1].length > 1 && context.measureText(`${lines[1]}...`).width > maxTextWidth) lines[1] = lines[1].slice(0, -1);
        lines[1] += "...";
    }
    const lineHeight = fontSize * 1.35;
    const boxWidth = Math.min(width - paddingX * 2, Math.max(...lines.map((line) => context.measureText(line).width)) + 32);
    const boxHeight = lines.length * lineHeight + 24;
    const x = (width - boxWidth) / 2;
    const y = height - boxHeight - Math.round(height * 0.1);
    context.fillStyle = "rgba(15, 23, 42, 0.74)";
    roundedRect(context, x, y, boxWidth, boxHeight, 18);
    context.fill();
    context.fillStyle = "#ffffff";
    context.textAlign = "center";
    context.textBaseline = "middle";
    lines.forEach((line, index) => context.fillText(line, width / 2, y + 18 + lineHeight * (index + 0.5)));
}

function supportedMimeType() {
    const candidates = [
        "video/webm;codecs=vp9,opus",
        "video/webm;codecs=vp8,opus",
        "video/webm",
    ];
    return candidates.find((mimeType) => MediaRecorder.isTypeSupported(mimeType)) || "";
}

export async function composeVideoFissionRoughCut(input: {
    project: VideoFissionProject;
    onProgress?: (progress: number, label: string) => void;
    signal?: AbortSignal;
}): Promise<VideoFissionAsset> {
    const { project } = input;
    if (!project.designDoc?.shots.length) throw new Error("请先生成设计文档");
    if (!project.sourceVideo) throw new Error("缺少参考视频");
    if (typeof MediaRecorder === "undefined") throw new Error("当前环境不支持视频合成");
    const generated = new Map(project.generatedVideos.map((asset) => [asset.id, asset]));
    const segments: Segment[] = project.designDoc.shots.map((shot) => {
        const generatedAsset = shot.generatedAssetId ? generated.get(shot.generatedAssetId) : undefined;
        return generatedAsset
            ? { shot, url: generatedAsset.url, start: 0, duration: Math.max(0.5, Math.min(shot.duration, (generatedAsset.durationMs || shot.duration * 1000) / 1000)) }
            : { shot, url: project.sourceVideo!.url, start: shot.sourceStart ?? shot.start, duration: Math.max(0.5, shot.duration) };
    });
    const width = 720;
    const height = 1280;
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("无法创建合成画布");
    const canvasStream = canvas.captureStream(30);
    const AudioContextCtor = window.AudioContext || (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    const audioContext = AudioContextCtor ? new AudioContextCtor() : null;
    await audioContext?.resume().catch(() => undefined);
    const audioDestination = audioContext?.createMediaStreamDestination();
    const audioTracks = audioDestination ? audioDestination.stream.getAudioTracks() : [];
    const stream = new MediaStream([...canvasStream.getVideoTracks(), ...audioTracks]);
    const mimeType = supportedMimeType();
    const recorder = new MediaRecorder(stream, {
        ...(mimeType ? { mimeType } : {}),
        videoBitsPerSecond: 5_000_000,
        audioBitsPerSecond: 128_000,
    });
    const chunks: BlobPart[] = [];
    recorder.ondataavailable = (event) => {
        if (event.data.size) chunks.push(event.data);
    };
    const stopped = new Promise<void>((resolve) => {
        recorder.onstop = () => resolve();
    });
    const videos: HTMLVideoElement[] = [];
    try {
        recorder.start(1000);
        for (let index = 0; index < segments.length; index += 1) {
            if (input.signal?.aborted) throw new DOMException("合成已取消", "AbortError");
            const segment = segments[index];
            input.onProgress?.(Math.round((index / segments.length) * 94), `正在合成镜头 ${index + 1}/${segments.length}`);
            const video = document.createElement("video");
            video.src = segment.url;
            video.crossOrigin = "anonymous";
            video.playsInline = true;
            video.preload = "auto";
            video.volume = 1;
            videos.push(video);
            await waitForMetadata(video);
            if (audioContext && audioDestination) {
                try {
                    const source = audioContext.createMediaElementSource(video);
                    source.connect(audioDestination);
                } catch {
                    // Video can still be rendered when its media element cannot route audio.
                }
            }
            await seekVideo(video, segment.start);
            await video.play();
            const startedAt = performance.now();
            const limitMs = segment.duration * 1000;
            await new Promise<void>((resolve) => {
                let frameId = 0;
                const tick = () => {
                    if (input.signal?.aborted || video.ended || performance.now() - startedAt >= limitMs) {
                        cancelAnimationFrame(frameId);
                        resolve();
                        return;
                    }
                    context.fillStyle = "#0c0a09";
                    context.fillRect(0, 0, width, height);
                    drawCover(context, video, width, height);
                    drawTextOverlay(context, segment.shot.onScreenText, width, height);
                    if (project.renderSettings.aigcDisclosure) drawDisclosure(context, width);
                    frameId = requestAnimationFrame(tick);
                };
                tick();
            });
            video.pause();
        }
        input.onProgress?.(98, "正在封装视频");
        recorder.stop();
        await stopped;
        const blob = new Blob(chunks, { type: mimeType || "video/webm" });
        if (!blob.size) throw new Error("合成结果为空");
        const uploaded = await uploadMediaFile(blob, "fission-output");
        return {
            id: nanoid(),
            kind: "output_video",
            name: `${project.name}-粗剪.webm`,
            mimeType: uploaded.mimeType || "video/webm",
            url: uploaded.url,
            storageKey: uploaded.storageKey,
            width,
            height,
            durationMs: uploaded.durationMs,
            bytes: uploaded.bytes,
            createdAt: Date.now(),
        };
    } finally {
        if (recorder.state !== "inactive") recorder.stop();
        videos.forEach((video) => {
            video.pause();
            video.removeAttribute("src");
            video.load();
        });
        stream.getTracks().forEach((track) => track.stop());
        await audioContext?.close().catch(() => undefined);
    }
}




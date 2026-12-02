import localforage from "localforage";
import { nanoid } from "nanoid";
import { scopedCanvasStoreName } from "@/lib/canvas-storage-scope";

import { requestAudioGeneration, storeGeneratedAudio } from "@/services/api/audio";
import { processVoiceWithLocalStyle } from "@/services/video-fission/voice-style";
import type { AiConfig } from "@/stores/use-config-store";
import type { VideoFissionAsset, VideoFissionProject, VideoFissionShot } from "@/types/video-fission";

const ttsCache = localforage.createInstance({ name: "infinite-canvas", storeName: scopedCanvasStoreName("video_fission_tts_cache") });

async function voiceCacheKey(text: string, config: AiConfig, model: string) {
    const parts = [model, config.audioVoice, config.audioSpeed, config.audioFormat, config.audioInstructions, text].map((value) => String(value || ""));
    const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(parts)));
    return Array.from(new Uint8Array(bytes)).map((value) => value.toString(16).padStart(2, "0")).join("");
}

export async function generateShotVoiceover(input: {
    config: AiConfig;
    project: VideoFissionProject;
    shot: VideoFissionShot;
    signal?: AbortSignal;
}): Promise<VideoFissionAsset> {
    const model = input.project.audioModel || input.config.audioModel || input.config.model;
    if (!model) throw new Error("后台创作分组还没有配置音频模型");
    const text = input.shot.voiceover.trim();
    if (!text) throw new Error(`第 ${input.shot.index} 镜没有旁白`);
    const generationConfig: AiConfig = { ...input.config, model, audioModel: model };
    const cacheKey = await voiceCacheKey(text, generationConfig, model);
    const cached = await ttsCache.getItem<Blob>(cacheKey).catch(() => null);
    const rawBlob = cached ?? await requestAudioGeneration(generationConfig, text, { signal: input.signal });
    if (!cached) void ttsCache.setItem(cacheKey, rawBlob).catch(() => undefined);
    const blob = await processVoiceWithLocalStyle(rawBlob, input.project.voiceStyle);
    const uploaded = await storeGeneratedAudio(blob, input.config.audioFormat || "mp3");
    return {
        id: nanoid(),
        kind: "voiceover",
        name: `镜头 ${input.shot.index} 旁白.${input.config.audioFormat || "mp3"}`,
        mimeType: uploaded.mimeType || blob.type || "audio/mpeg",
        url: uploaded.url,
        storageKey: uploaded.storageKey,
        durationMs: uploaded.durationMs,
        bytes: uploaded.bytes,
        createdAt: Date.now(),
    };
}

export async function uploadBgm(file: File): Promise<VideoFissionAsset> {
    if (!file.type.startsWith("audio/")) throw new Error("请选择音频文件");
    const { uploadMediaFile } = await import("@/services/file-storage");
    const uploaded = await uploadMediaFile(file, "fission-bgm");
    return {
        id: nanoid(),
        kind: "bgm",
        name: file.name,
        mimeType: uploaded.mimeType || file.type || "audio/mpeg",
        url: uploaded.url,
        storageKey: uploaded.storageKey,
        durationMs: uploaded.durationMs,
        bytes: uploaded.bytes,
        createdAt: Date.now(),
    };
}



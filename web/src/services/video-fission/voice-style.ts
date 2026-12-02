import { nanoid } from "nanoid";

import { uploadMediaFile } from "@/services/file-storage";
import type { VideoFissionAsset, VideoFissionVoiceStyle } from "@/types/video-fission";

export type VoiceReferenceAnalysis = {
    durationMs: number;
    pitchHz: number;
    energy: number;
    brightness: number;
};

function clamp(value: number, min: number, max: number) {
    return Math.min(max, Math.max(min, value));
}

export function deriveVoiceStyleFromAnalysis(analysis: VoiceReferenceAnalysis): Pick<VideoFissionVoiceStyle, "pitchSemitones" | "speedFactor" | "bassDb" | "trebleDb"> {
    const pitchRatio = analysis.pitchHz > 0 ? analysis.pitchHz / 190 : 1;
    return {
        pitchSemitones: Number(clamp(12 * Math.log2(pitchRatio), -4, 4).toFixed(2)),
        speedFactor: 1,
        bassDb: Number(clamp((0.16 - analysis.energy) * 18, -2.5, 2.5).toFixed(2)),
        trebleDb: Number(clamp((analysis.brightness - 0.18) * 10, -2.5, 2.5).toFixed(2)),
    };
}

function estimatePitch(samples: Float32Array, sampleRate: number) {
    const step = Math.max(1, Math.floor(sampleRate / 16000));
    const reduced: number[] = [];
    for (let index = 0; index < samples.length; index += step) reduced.push(samples[index]);
    const rate = sampleRate / step;
    const size = Math.min(4096, Math.floor(reduced.length / 2));
    if (size < 512) return 0;
    const start = Math.max(0, Math.floor((reduced.length - size) / 2));
    const minLag = Math.floor(rate / 400);
    const maxLag = Math.min(size - 1, Math.ceil(rate / 70));
    let bestLag = 0;
    let bestScore = 0;
    for (let lag = minLag; lag <= maxLag; lag += 1) {
        let score = 0;
        for (let index = start; index < start + size - lag; index += 1) score += reduced[index] * reduced[index + lag];
        if (score > bestScore) {
            bestScore = score;
            bestLag = lag;
        }
    }
    return bestLag ? rate / bestLag : 0;
}

export async function analyzeVoiceReference(file: File): Promise<{ asset: VideoFissionAsset; analysis: VoiceReferenceAnalysis }> {
    if (!file.type.startsWith("audio/")) throw new Error("请选择音频文件作为声线参考");
    if (file.size > 30 * 1024 * 1024) throw new Error("声线参考音频不能超过 30 MB");
    const arrayBuffer = await file.arrayBuffer();
    const AudioContextCtor = window.AudioContext || (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextCtor) throw new Error("当前环境无法分析声线参考音频");
    const context = new AudioContextCtor();
    try {
        const buffer = await context.decodeAudioData(arrayBuffer.slice(0));
        const samples = buffer.getChannelData(0);
        let sum = 0;
        let crossings = 0;
        for (let index = 0; index < samples.length; index += 1) {
            sum += samples[index] * samples[index];
            if (index && Math.sign(samples[index]) !== Math.sign(samples[index - 1])) crossings += 1;
        }
        const energy = clamp(Math.sqrt(sum / Math.max(1, samples.length)) * 4, 0, 1);
        const brightness = clamp(crossings / Math.max(1, samples.length) * 5, 0, 1);
        const pitchHz = estimatePitch(samples, buffer.sampleRate);
        const uploaded = await uploadMediaFile(file, "fission-voice-reference");
        return {
            asset: {
                id: nanoid(),
                kind: "voice_reference",
                name: file.name,
                mimeType: uploaded.mimeType || file.type || "audio/mpeg",
                url: uploaded.url,
                storageKey: uploaded.storageKey,
                durationMs: uploaded.durationMs || Math.round(buffer.duration * 1000),
                bytes: uploaded.bytes,
                createdAt: Date.now(),
            },
            analysis: {
                durationMs: uploaded.durationMs || Math.round(buffer.duration * 1000),
                pitchHz: Number(pitchHz.toFixed(1)),
                energy,
                brightness,
            },
        };
    } finally {
        await context.close().catch(() => undefined);
    }
}

type VoiceTransformBridge = {
    processVoiceAudio?: (payload: Record<string, unknown>) => Promise<{ data: ArrayBuffer | Uint8Array; mimeType: string; durationMs?: number; bytes?: number }>;
};

export async function processVoiceWithLocalStyle(blob: Blob, voiceStyle: VideoFissionVoiceStyle): Promise<Blob> {
    const bridge = (window as Window & { createDesktop?: VoiceTransformBridge }).createDesktop;
    if (!bridge?.processVoiceAudio) return blob;
    const style = voiceStyle.enabled ? voiceStyle : { pitchSemitones: 0, speedFactor: 1, bassDb: 0, trebleDb: 0 };
    const sourceBytes = new Uint8Array(await blob.arrayBuffer());
    const result = await bridge.processVoiceAudio({
        data: sourceBytes,
        mimeType: blob.type || "audio/mpeg",
        pitchSemitones: style.pitchSemitones,
        speedFactor: style.speedFactor,
        bassDb: style.bassDb,
        trebleDb: style.trebleDb,
    });
    const bytes = result.data instanceof Uint8Array ? result.data : new Uint8Array(result.data);
    const data = new Uint8Array(bytes.byteLength);
    data.set(bytes);
    return new Blob([data.buffer], { type: result.mimeType || "audio/mpeg" });
}


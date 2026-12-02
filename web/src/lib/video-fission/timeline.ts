import type { VideoFissionShot, VideoFissionTimelineMode } from "@/types/video-fission";

export const VOICE_GAP_SECONDS = 0.45;
export const MIN_VOICED_SHOT_SECONDS = 1.5;
export const MAX_VOICED_SHOT_SECONDS = 20;
export const FRAME_SECONDS = 1 / 30;

/** Author-compatible fallback estimate: 4.2 CJK chars/s, 2.8 Latin words/s, 0.2s per punctuation, +15% safety margin. */
export function estimateSpeechSeconds(text: string): number {
    const clean = (text || "").replace(/\s+/g, " ").trim();
    if (!clean) return 0;
    let cjkChars = 0;
    let pauses = 0;
    let latin = "";
    for (const character of Array.from(clean)) {
        if (/[⺀-鿿豈-﫿぀-ヿ가-힣]/.test(character)) cjkChars += 1;
        else if (/[。！？；，、：…!?;,.]/.test(character)) pauses += 1;
        else latin += character;
    }
    const latinWords = latin.split(/\s+/).filter(Boolean).length;
    return Math.max(1, (cjkChars / 4.2 + latinWords / 2.8 + pauses * 0.2) * 1.15);
}

export function resolvedVoiceSeconds(shot: VideoFissionShot): number {
    if (shot.audioDurationMs && shot.audioDurationMs > 0) return shot.audioDurationMs / 1000;
    if (shot.voiceoverAssetId && shot.voiceover.trim()) return estimateSpeechSeconds(shot.voiceover);
    return 0;
}

export function speechEndMs(shot: VideoFissionShot): number {
    const voiceSec = resolvedVoiceSeconds(shot);
    const displayMs = Math.round(shot.duration * 1000);
    const speechMs = voiceSec > 0 ? Math.round(voiceSec * 1000) : displayMs;
    return Math.round(shot.start * 1000) + Math.max(0, Math.min(displayMs, speechMs));
}

export type VoiceTimelineReflow = {
    shots: VideoFissionShot[];
    overflowShotIds: string[];
    changed: boolean;
};

export function reflowShotsForVoice(shots: VideoFissionShot[], mode: VideoFissionTimelineMode): VoiceTimelineReflow {
    const overflowShotIds: string[] = [];
    let cursor = 0;
    let changed = false;
    const next = shots.map((shot) => {
        const voiceSec = resolvedVoiceSeconds(shot);
        if (mode === "reference-locked") {
            if (voiceSec > shot.duration + FRAME_SECONDS) overflowShotIds.push(shot.id);
            return shot;
        }
        const targetDuration = voiceSec > 0
            ? Math.min(MAX_VOICED_SHOT_SECONDS, Math.max(MIN_VOICED_SHOT_SECONDS, voiceSec + VOICE_GAP_SECONDS))
            : Math.max(MIN_VOICED_SHOT_SECONDS, Math.min(MAX_VOICED_SHOT_SECONDS, shot.duration || 3));
        const start = Number(cursor.toFixed(3));
        const duration = Number(targetDuration.toFixed(3));
        if (Math.abs(start - shot.start) > 0.001 || Math.abs(duration - shot.duration) > 0.001) changed = true;
        cursor += duration;
        return { ...shot, start, sourceStart: shot.sourceStart ?? shot.start, duration };
    });
    return { shots: next, overflowShotIds, changed };
}

export function voiceTimelineError(shot: VideoFissionShot): string | undefined {
    const voiceSec = resolvedVoiceSeconds(shot);
    if (!voiceSec) return undefined;
    if (voiceSec <= shot.duration + FRAME_SECONDS) return undefined;
    return `第 ${shot.index} 镜旁白 ${voiceSec.toFixed(2)}s，超过锁定镜头 ${shot.duration.toFixed(2)}s，请缩短文案或重新配音`;
}



import type { VideoFissionAudioSettings, VideoFissionProject, VideoFissionShot, VideoFissionSubtitleStyle } from "@/types/video-fission";
import { speechEndMs } from "@/lib/video-fission/timeline";

export type SubtitleCue = {
    index: number;
    startMs: number;
    endMs: number;
    text: string;
    style: VideoFissionSubtitleStyle;
};

export type VoiceoverCue = {
    shotId: string;
    startMs: number;
    durationMs: number;
    assetId?: string;
    text: string;
};

export type AudioMixPlan = {
    voiceovers: VoiceoverCue[];
    bgmAssetId?: string;
    bgmVolume: number;
    bgmFadeInSec: number;
    bgmFadeOutSec: number;
    bgmLoop: boolean;
};

const percent = (value: number) => `${Math.round(value * 100)}%`;

export function buildSubtitleCues(project: VideoFissionProject, shots: VideoFissionShot[] = project.designDoc?.shots || []): SubtitleCue[] {
    return shots
        .filter((shot) => shot.onScreenText.trim())
        .map((shot, index) => ({
            index: index + 1,
            startMs: Math.round(shot.start * 1000),
            endMs: speechEndMs(shot),
            text: shot.onScreenText.trim(),
            style: shot.subtitleStyle || "bold",
        }));
}

export function buildVoiceoverCues(shots: VideoFissionShot[]): VoiceoverCue[] {
    return shots
        .filter((shot) => shot.voiceoverAssetId || shot.voiceover.trim())
        .map((shot) => ({
            shotId: shot.id,
            startMs: Math.round(shot.start * 1000),
            durationMs: shot.audioDurationMs || Math.round(shot.duration * 1000),
            assetId: shot.voiceoverAssetId,
            text: shot.voiceover,
        }));
}

export function buildAudioMixPlan(project: VideoFissionProject, shots: VideoFissionShot[] = project.designDoc?.shots || []): AudioMixPlan {
    return {
        voiceovers: buildVoiceoverCues(shots),
        bgmAssetId: project.audioSettings.bgmAssetId,
        bgmVolume: project.audioSettings.bgmVolume,
        bgmFadeInSec: project.audioSettings.bgmFadeInSec,
        bgmFadeOutSec: project.audioSettings.bgmFadeOutSec,
        bgmLoop: project.audioSettings.bgmLoop,
    };
}

function assTime(ms: number) {
    const total = Math.max(0, Math.round(ms));
    const hours = Math.floor(total / 3_600_000);
    const minutes = Math.floor(total / 60_000) % 60;
    const seconds = Math.floor(total / 1000) % 60;
    const centiseconds = Math.floor((total % 1000) / 10);
    return `${hours}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}.${String(centiseconds).padStart(2, "0")}`;
}

function assColor(style: VideoFissionSubtitleStyle) {
    if (style === "yellow-highlight") return "&H0000FFFF";
    return "&H00FFFFFF";
}

export function buildAssSubtitles(cues: SubtitleCue[], input?: { width?: number; height?: number }): string {
    const width = input?.width || 1080;
    const height = input?.height || 1920;
    const fontSize = Math.round(width * 0.045);
    return [
        "[Script Info]",
        "ScriptType: v4.00+",
        `PlayResX: ${width}`,
        `PlayResY: ${height}`,
        "WrapStyle: 2",
        "ScaledBorderAndShadow: yes",
        "",
        "[V4+ Styles]",
        "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
        `Style: Clean,Microsoft YaHei,${fontSize},&H00FFFFFF,&H000000FF,&H00101010,&H66000000,0,0,0,0,100,100,0,0,1,2,1,2,80,80,150,1`,
        `Style: Bold,Microsoft YaHei,${fontSize},&H00FFFFFF,&H000000FF,&H00101010,&H66000000,-1,0,0,0,100,100,0,0,1,3,1,2,80,80,150,1`,
        `Style: Highlight,Microsoft YaHei,${fontSize},${assColor("yellow-highlight")},&H000000FF,&H00101010,&H66000000,-1,0,0,0,100,100,0,0,1,3,1,2,80,80,150,1`,
        `Style: Karaoke,Microsoft YaHei,${fontSize},&H00FFFFFF,&H000000FF,&H00101010,&H66000000,-1,0,0,0,100,100,0,0,1,3,1,2,80,80,150,1`,
        "",
        "[Events]",
        "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
        ...cues.map((cue) => {
            const style = cue.style === "yellow-highlight" ? "Highlight" : cue.style === "karaoke" ? "Karaoke" : cue.style === "clean" ? "Clean" : "Bold";
            const text = cue.style === "karaoke" ? karaokeText(cue.text, cue.endMs - cue.startMs) : escapeAss(cue.text);
            return `Dialogue: 0,${assTime(cue.startMs)},${assTime(cue.endMs)},${style},,0,0,0,,${text}`;
        }),
        "",
    ].join("\n");
}

function karaokeText(value: string, durationMs: number) {
    const characters = Array.from(value.replace(/\r?\n/g, " "));
    if (!characters.length) return "";
    const perCharacterCentiseconds = Math.max(1, Math.round((durationMs / characters.length) / 10));
    return characters.map((character) => `{\\k${perCharacterCentiseconds}}${escapeAss(character)}`).join("");
}

function escapeAss(value: string) {
    return value.replace(/\\/g, "\\\\").replace(/\{/g, "\\{").replace(/\}/g, "\\}").replace(/\r?\n/g, "\\N");
}

export function buildSplitAudioPlan(project: VideoFissionProject, input?: { width?: number; height?: number }) {
    const subtitles = project.audioSettings.subtitleEnabled ? buildSubtitleCues(project) : [];
    const voiceovers = project.audioSettings.voiceoverEnabled ? buildVoiceoverCues(project.designDoc?.shots || []) : [];
    return {
        subtitles,
        voiceovers,
        ass: buildAssSubtitles(subtitles, input),
        mix: buildAudioMixPlan(project),
    };
}

export function audioSettingsSummary(settings: VideoFissionAudioSettings): string {
    return `旁白 ${settings.voiceoverEnabled ? "开" : "关"} · 字幕 ${settings.subtitleEnabled ? "开" : "关"} · BGM ${percent(settings.bgmVolume)}`;
}





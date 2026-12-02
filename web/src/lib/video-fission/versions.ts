import { nanoid } from "nanoid";

import type { VideoFissionAbVariant, VideoFissionAudioSettings, VideoFissionDesignDoc, VideoFissionRenderSettings, VideoFissionVersion } from "@/types/video-fission";

export function createVersionFromDesign(input: {
    name: string;
    designDoc: VideoFissionDesignDoc;
    renderSettings: VideoFissionRenderSettings;
    audioSettings: VideoFissionAudioSettings;
}): VideoFissionVersion {
    const now = Date.now();
    return {
        id: nanoid(),
        name: input.name.trim() || `版本 ${input.designDoc.revision}`,
        designDoc: structuredClone(input.designDoc),
        renderSettings: { ...input.renderSettings },
        audioSettings: { ...input.audioSettings },
        createdAt: now,
        updatedAt: now,
    };
}

export function duplicateVersion(version: VideoFissionVersion): VideoFissionVersion {
    const now = Date.now();
    return {
        ...structuredClone(version),
        id: nanoid(),
        name: `${version.name} · 副本`,
        outputVideo: undefined,
        createdAt: now,
        updatedAt: now,
    };
}

export function applyAbVariant(designDoc: VideoFissionDesignDoc, variant: VideoFissionAbVariant): VideoFissionDesignDoc {
    const shots = designDoc.shots.map((shot, index) => ({
        ...shot,
        onScreenText: index === 0 && variant.hookOverride.trim() ? variant.hookOverride.trim() : shot.onScreenText,
        voiceover: index === 0 && variant.hookOverride.trim() ? variant.hookOverride.trim() : shot.voiceover,
        subtitleStyle: variant.subtitleStyle,
    }));
    return {
        ...structuredClone(designDoc),
        id: nanoid(),
        revision: designDoc.revision + 1,
        title: `${designDoc.title} · ${variant.label}`,
        shots,
    };
}

export function enabledAbVariants(variants: VideoFissionAbVariant[]): VideoFissionAbVariant[] {
    return variants.filter((variant) => variant.enabled);
}

export function createAbVersionSet(input: {
    baseDoc: VideoFissionDesignDoc;
    versions: VideoFissionVersion[];
    variants: VideoFissionAbVariant[];
    renderSettings: VideoFissionRenderSettings;
    audioSettings: VideoFissionAudioSettings;
}): VideoFissionVersion[] {
    const existingNames = new Set(input.versions.map((version) => version.name));
    return input.variants
        .filter((variant) => variant.enabled)
        .filter((variant) => !existingNames.has(`${input.baseDoc.title} · ${variant.label}`))
        .map((variant) => createVersionFromDesign({
            name: `${input.baseDoc.title} · ${variant.label}`,
            designDoc: applyAbVariant(input.baseDoc, variant),
            renderSettings: input.renderSettings,
            audioSettings: input.audioSettings,
        }));
}

import localforage from "localforage";

import { scopedCanvasStoreName } from "@/lib/canvas-storage-scope";
import { createDefaultAbVariants, createDefaultAudioSettings, createDefaultBudget, createDefaultRenderSettings, createEmptyWorkspace } from "@/lib/video-fission/plan";
import { resolveMediaUrl } from "@/services/file-storage";
import { resolveImageUrl } from "@/services/image-storage";
import type {
    VideoFissionAbVariant,
    VideoFissionAsset,
    VideoFissionAudioSettings,
    VideoFissionBudget,
    VideoFissionComplianceReport,
    VideoFissionDesignDoc,
    VideoFissionMaterial,
    VideoFissionProject,
    VideoFissionQualityReport,
    VideoFissionRenderSettings,
    VideoFissionShot,
    VideoFissionTask,
    VideoFissionVersion,
    VideoFissionWorkspace,
} from "@/types/video-fission";

const WORKSPACE_KEY = "workspace";
const store = localforage.createInstance({
    name: "infinite-canvas",
    storeName: scopedCanvasStoreName("video_fission_workspace"),
});

const assetKinds = ["source_video", "product_image", "frame", "keyframe", "generated_video", "output_video", "voice_reference", "voiceover", "bgm", "logo", "material_video"];
const shotRoles = ["hook", "pain", "proof", "product", "scenario", "offer", "cta"];
const shotStatuses = ["draft", "queued", "generating", "ready", "failed"];
const subtitleStyles = ["clean", "bold", "yellow-highlight", "karaoke"];
const transitions = ["none", "fade", "slide-left", "zoom"];

function text(value: unknown, fallback = "") {
    return typeof value === "string" ? value : fallback;
}

function number(value: unknown, fallback = 0) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
}

function normalizeAsset(value: unknown): VideoFissionAsset | null {
    if (!value || typeof value !== "object") return null;
    const record = value as Record<string, unknown>;
    const id = text(record.id).trim();
    const url = text(record.url).trim();
    if (!id || !url) return null;
    return {
        id,
        kind: assetKinds.includes(text(record.kind)) ? text(record.kind) as VideoFissionAsset["kind"] : "generated_video",
        name: text(record.name, "素材"),
        mimeType: text(record.mimeType, "application/octet-stream"),
        url,
        storageKey: typeof record.storageKey === "string" ? record.storageKey : undefined,
        width: number(record.width) || undefined,
        height: number(record.height) || undefined,
        durationMs: number(record.durationMs) || undefined,
        bytes: number(record.bytes) || undefined,
        createdAt: number(record.createdAt, Date.now()),
    };
}

function normalizeShot(value: unknown, index: number): VideoFissionShot {
    const record = value && typeof value === "object" ? value as Record<string, unknown> : {};
    const interrupted = record.status === "queued" || record.status === "generating";
    return {
        id: text(record.id, crypto.randomUUID()),
        index: number(record.index, index + 1),
        start: number(record.start),
        sourceStart: number(record.sourceStart) || number(record.start),
        duration: number(record.duration),
        role: shotRoles.includes(text(record.role)) ? text(record.role) as VideoFissionShot["role"] : "product",
        description: text(record.description),
        voiceover: text(record.voiceover),
        onScreenText: text(record.onScreenText),
        prompt: text(record.prompt),
        negativePrompt: text(record.negativePrompt),
        frameAssetId: typeof record.frameAssetId === "string" ? record.frameAssetId : undefined,
        keyframeAssetId: typeof record.keyframeAssetId === "string" ? record.keyframeAssetId : undefined,
        voiceoverAssetId: typeof record.voiceoverAssetId === "string" ? record.voiceoverAssetId : undefined,
        audioDurationMs: number(record.audioDurationMs) || undefined,
        subtitleStyle: subtitleStyles.includes(text(record.subtitleStyle)) ? text(record.subtitleStyle) as VideoFissionShot["subtitleStyle"] : "bold",
        transition: transitions.includes(text(record.transition)) ? text(record.transition) as VideoFissionShot["transition"] : "fade",
        locked: Boolean(record.locked),
        status: shotStatuses.includes(text(record.status)) ? (interrupted ? "failed" : text(record.status) as VideoFissionShot["status"]) : "draft",
        generatedAssetId: typeof record.generatedAssetId === "string" ? record.generatedAssetId : undefined,
        error: interrupted ? "页面刷新时任务尚未完成，请重新生成此镜" : typeof record.error === "string" ? record.error : undefined,
    };
}

function normalizeDesignDoc(value: unknown): VideoFissionDesignDoc | undefined {
    if (!value || typeof value !== "object") return undefined;
    const record = value as Record<string, unknown>;
    const rawShots = Array.isArray(record.shots) ? record.shots : [];
    return {
        id: text(record.id, crypto.randomUUID()),
        revision: number(record.revision, 1),
        title: text(record.title),
        summary: text(record.summary),
        hook: text(record.hook),
        visualStyle: text(record.visualStyle),
        voiceoverStyle: text(record.voiceoverStyle),
        shots: rawShots.map(normalizeShot),
        createdAt: number(record.createdAt, Date.now()),
    };
}

function normalizeRenderSettings(value: unknown): VideoFissionRenderSettings {
    const defaults = createDefaultRenderSettings();
    const record = value && typeof value === "object" ? value as Record<string, unknown> : {};
    return {
        aspect: record.aspect === "1:1" || record.aspect === "16:9" ? record.aspect : "9:16",
        resolution: record.resolution === "720p" ? "720p" : "1080p",
        fps: record.fps === 24 ? 24 : 30,
        transition: transitions.includes(text(record.transition)) ? text(record.transition) as VideoFissionRenderSettings["transition"] : defaults.transition,
        endCardEnabled: record.endCardEnabled !== false,
        endCardText: text(record.endCardText, defaults.endCardText),
        aigcDisclosure: record.aigcDisclosure !== false,
    };
}

function normalizeVoiceStyle(value: unknown): VideoFissionProject["voiceStyle"] {
    const record = value && typeof value === "object" ? value as Record<string, unknown> : {};
    return {
        enabled: Boolean(record.enabled),
        referenceAssetId: typeof record.referenceAssetId === "string" ? record.referenceAssetId : undefined,
        referenceDurationMs: number(record.referenceDurationMs) || undefined,
        detectedPitchHz: number(record.detectedPitchHz) || undefined,
        detectedEnergy: number(record.detectedEnergy) || undefined,
        detectedBrightness: number(record.detectedBrightness) || undefined,
        pitchSemitones: Math.max(-12, Math.min(12, number(record.pitchSemitones))),
        speedFactor: Math.max(0.5, Math.min(2, number(record.speedFactor, 1))),
        bassDb: Math.max(-12, Math.min(12, number(record.bassDb))),
        trebleDb: Math.max(-12, Math.min(12, number(record.trebleDb))),
    };
}

function normalizeAudioSettings(value: unknown): VideoFissionAudioSettings {
    const defaults = createDefaultAudioSettings();
    const record = value && typeof value === "object" ? value as Record<string, unknown> : {};
    return {
        bgmAssetId: typeof record.bgmAssetId === "string" ? record.bgmAssetId : undefined,
        bgmVolume: Math.max(0, Math.min(1, number(record.bgmVolume, defaults.bgmVolume))),
        bgmFadeInSec: Math.max(0, number(record.bgmFadeInSec, defaults.bgmFadeInSec)),
        bgmFadeOutSec: Math.max(0, number(record.bgmFadeOutSec, defaults.bgmFadeOutSec)),
        bgmLoop: record.bgmLoop !== false,
        voiceoverEnabled: record.voiceoverEnabled !== false,
        subtitleEnabled: record.subtitleEnabled !== false,
    };
}

function normalizeBudget(value: unknown): VideoFissionBudget {
    const defaults = createDefaultBudget();
    const record = value && typeof value === "object" ? value as Record<string, unknown> : {};
    return {
        maxCost: Math.max(0, number(record.maxCost, defaults.maxCost)),
        currency: text(record.currency, defaults.currency),
        unitShotCost: number(record.unitShotCost) || undefined,
    };
}

function normalizeAbVariants(value: unknown): VideoFissionAbVariant[] {
    if (!Array.isArray(value) || !value.length) return createDefaultAbVariants();
    return value.map((item, index) => {
        const record = item && typeof item === "object" ? item as Record<string, unknown> : {};
        return {
            id: text(record.id, crypto.randomUUID()),
            label: text(record.label, `版本 ${index + 1}`),
            hookOverride: text(record.hookOverride),
            subtitleStyle: subtitleStyles.includes(text(record.subtitleStyle)) ? text(record.subtitleStyle) as VideoFissionAbVariant["subtitleStyle"] : "bold",
            bgmMood: text(record.bgmMood, "energetic"),
            enabled: Boolean(record.enabled),
        };
    });
}

function normalizeTasks(value: unknown): VideoFissionTask[] {
    if (!Array.isArray(value)) return [];
    return value.map((item) => {
        const record = item && typeof item === "object" ? item as Record<string, unknown> : {};
        return {
            id: text(record.id, crypto.randomUUID()),
            type: ["video", "audio", "keyframe", "render", "batch"].includes(text(record.type)) ? text(record.type) as VideoFissionTask["type"] : "video",
            status: (record.status === "queued" || record.status === "running") && !record.task
                ? "failed"
                : ["queued", "running", "completed", "failed", "canceled"].includes(text(record.status)) ? text(record.status) as VideoFissionTask["status"] : "failed",
            versionId: typeof record.versionId === "string" ? record.versionId : undefined,
            shotId: typeof record.shotId === "string" ? record.shotId : undefined,
            model: typeof record.model === "string" ? record.model : undefined,
            provider: typeof record.provider === "string" ? record.provider : undefined,
            task: record.task && typeof record.task === "object" ? record.task as VideoFissionTask["task"] : undefined,
            progress: number(record.progress) || undefined,
            error: (record.status === "queued" || record.status === "running") && !record.task
                ? "任务记录缺少远端任务 ID，无法自动恢复"
                : typeof record.error === "string" ? record.error : undefined,
            createdAt: number(record.createdAt, Date.now()),
            updatedAt: number(record.updatedAt, Date.now()),
        };
    });
}

function normalizeQuality(value: unknown): VideoFissionQualityReport | undefined {
    if (!value || typeof value !== "object") return undefined;
    const record = value as Record<string, unknown>;
    return {
        status: ["pass", "warning", "fail"].includes(text(record.status)) ? text(record.status) as VideoFissionQualityReport["status"] : "warning",
        issues: Array.isArray(record.issues) ? record.issues as VideoFissionQualityReport["issues"] : [],
        checkedAt: number(record.checkedAt, Date.now()),
        outputVerified: typeof record.outputVerified === "boolean" ? record.outputVerified : undefined,
    };
}

function normalizeCompliance(value: unknown): VideoFissionComplianceReport | undefined {
    if (!value || typeof value !== "object") return undefined;
    const record = value as Record<string, unknown>;
    return {
        status: ["pass", "warning", "fail"].includes(text(record.status)) ? text(record.status) as VideoFissionComplianceReport["status"] : "warning",
        issues: Array.isArray(record.issues) ? record.issues as VideoFissionComplianceReport["issues"] : [],
        checkedAt: number(record.checkedAt, Date.now()),
        disclosurePresent: Boolean(record.disclosurePresent),
    };
}

function normalizeVersion(value: unknown, index: number): VideoFissionVersion | null {
    if (!value || typeof value !== "object") return null;
    const record = value as Record<string, unknown>;
    const designDoc = normalizeDesignDoc(record.designDoc);
    if (!designDoc) return null;
    return {
        id: text(record.id, crypto.randomUUID()),
        name: text(record.name, `版本 ${index + 1}`),
        designDoc,
        outputVideo: normalizeAsset(record.outputVideo) || undefined,
        renderSettings: normalizeRenderSettings(record.renderSettings),
        audioSettings: normalizeAudioSettings(record.audioSettings),
        createdAt: number(record.createdAt, Date.now()),
        updatedAt: number(record.updatedAt, Date.now()),
    };
}

function normalizeMaterial(value: unknown): VideoFissionMaterial | null {
    if (!value || typeof value !== "object") return null;
    const record = value as Record<string, unknown>;
    const asset = normalizeAsset(record.asset);
    if (!asset) return null;
    return {
        id: text(record.id, crypto.randomUUID()),
        kind: ["product_image", "reference_video", "bgm", "logo"].includes(text(record.kind)) ? text(record.kind) as VideoFissionMaterial["kind"] : "product_image",
        name: text(record.name, asset.name),
        asset,
        tags: Array.isArray(record.tags) ? record.tags.map(String) : [],
        createdAt: number(record.createdAt, Date.now()),
    };
}

function normalizeProject(value: unknown): VideoFissionProject | null {
    if (!value || typeof value !== "object") return null;
    const record = value as Record<string, unknown>;
    const id = text(record.id).trim();
    if (!id) return null;
    const brief = record.brief && typeof record.brief === "object" ? record.brief as Record<string, unknown> : {};
    const versions = Array.isArray(record.versions) ? record.versions.map(normalizeVersion).filter((item): item is VideoFissionVersion => Boolean(item)) : [];
    const designDoc = normalizeDesignDoc(record.designDoc);
    return {
        id,
        userId: number(record.userId),
        name: text(record.name, "视频裂变项目"),
        stage: ["setup", "analyzed", "design_ready", "generating", "ready", "failed"].includes(text(record.stage)) ? text(record.stage) as VideoFissionProject["stage"] : "setup",
        timelineMode: record.timelineMode === "voice-driven" ? "voice-driven" : "reference-locked",
        brief: {
            productName: text(brief.productName),
            description: text(brief.description),
            sellingPoints: Array.isArray(brief.sellingPoints) ? brief.sellingPoints.map(String).filter(Boolean) : [],
            targetAudience: text(brief.targetAudience),
            platform: text(brief.platform, "抖音 / 小红书 / 视频号"),
            tone: text(brief.tone, "真实、口语、节奏快"),
            extraRequirements: text(brief.extraRequirements),
        },
        sourceVideo: normalizeAsset(record.sourceVideo) || undefined,
        productImages: Array.isArray(record.productImages) ? record.productImages.map(normalizeAsset).filter((item): item is VideoFissionAsset => Boolean(item)) : [],
        frames: Array.isArray(record.frames) ? record.frames.map(normalizeAsset).filter((item): item is VideoFissionAsset => Boolean(item)) : [],
        keyframes: Array.isArray(record.keyframes) ? record.keyframes.map(normalizeAsset).filter((item): item is VideoFissionAsset => Boolean(item)) : [],
        voiceovers: Array.isArray(record.voiceovers) ? record.voiceovers.map(normalizeAsset).filter((item): item is VideoFissionAsset => Boolean(item)) : [],
        voiceReference: normalizeAsset(record.voiceReference) || undefined,
        bgm: normalizeAsset(record.bgm) || undefined,
        analysis: record.analysis && typeof record.analysis === "object" ? {
            durationMs: number((record.analysis as Record<string, unknown>).durationMs),
            width: number((record.analysis as Record<string, unknown>).width),
            height: number((record.analysis as Record<string, unknown>).height),
            shotCount: number((record.analysis as Record<string, unknown>).shotCount),
            summary: text((record.analysis as Record<string, unknown>).summary),
            sourceShots: Array.isArray((record.analysis as Record<string, unknown>).sourceShots)
                ? ((record.analysis as Record<string, unknown>).sourceShots as unknown[]).map((shot, index) => {
                    const item = shot as Record<string, unknown>;
                    return { index: number(item.index, index + 1), start: number(item.start), duration: number(item.duration) };
                })
                : [],
        } : undefined,
        designDoc,
        versions,
        activeVersionId: typeof record.activeVersionId === "string" ? record.activeVersionId : undefined,
        generatedVideos: Array.isArray(record.generatedVideos) ? record.generatedVideos.map(normalizeAsset).filter((item): item is VideoFissionAsset => Boolean(item)) : [],
        outputVideo: normalizeAsset(record.outputVideo) || undefined,
        textModel: typeof record.textModel === "string" ? record.textModel : undefined,
        imageModel: typeof record.imageModel === "string" ? record.imageModel : undefined,
        videoModel: typeof record.videoModel === "string" ? record.videoModel : undefined,
        audioModel: typeof record.audioModel === "string" ? record.audioModel : undefined,
        renderSettings: normalizeRenderSettings(record.renderSettings),
        audioSettings: normalizeAudioSettings(record.audioSettings),
        voiceStyle: normalizeVoiceStyle(record.voiceStyle),
        budget: normalizeBudget(record.budget),
        tasks: normalizeTasks(record.tasks),
        quality: normalizeQuality(record.quality),
        compliance: normalizeCompliance(record.compliance),
        abVariants: normalizeAbVariants(record.abVariants),
        templateId: typeof record.templateId === "string" ? record.templateId : undefined,
        createdAt: number(record.createdAt, Date.now()),
        updatedAt: number(record.updatedAt, Date.now()),
    };
}

function normalizeWorkspace(value: unknown): VideoFissionWorkspace {
    if (!value || typeof value !== "object") return createEmptyWorkspace();
    const record = value as Record<string, unknown>;
    const projects = Array.isArray(record.projects) ? record.projects.map(normalizeProject).filter((item): item is VideoFissionProject => Boolean(item)) : [];
    return {
        version: 2,
        projects,
        materials: Array.isArray(record.materials) ? record.materials.map(normalizeMaterial).filter((item): item is VideoFissionMaterial => Boolean(item)) : [],
        activeProjectId: typeof record.activeProjectId === "string" && projects.some((project) => project.id === record.activeProjectId) ? record.activeProjectId : projects[0]?.id,
        updatedAt: number(record.updatedAt, Date.now()),
    };
}

async function resolveAsset(asset: VideoFissionAsset): Promise<VideoFissionAsset> {
    if (!asset.storageKey) return asset;
    const isImage = asset.kind === "product_image" || asset.kind === "keyframe" || asset.kind === "logo";
    const url = isImage ? await resolveImageUrl(asset.storageKey, asset.url) : await resolveMediaUrl(asset.storageKey, asset.url);
    return { ...asset, url };
}

async function hydrateProject(project: VideoFissionProject): Promise<VideoFissionProject> {
    const [sourceVideo, productImages, frames, keyframes, voiceovers, voiceReference, bgm, generatedVideos, outputVideo, versions] = await Promise.all([
        project.sourceVideo ? resolveAsset(project.sourceVideo) : Promise.resolve(undefined),
        Promise.all(project.productImages.map(resolveAsset)),
        Promise.all(project.frames.map(resolveAsset)),
        Promise.all(project.keyframes.map(resolveAsset)),
        Promise.all(project.voiceovers.map(resolveAsset)),
        project.voiceReference ? resolveAsset(project.voiceReference) : Promise.resolve(undefined),
        project.bgm ? resolveAsset(project.bgm) : Promise.resolve(undefined),
        Promise.all(project.generatedVideos.map(resolveAsset)),
        project.outputVideo ? resolveAsset(project.outputVideo) : Promise.resolve(undefined),
        Promise.all(project.versions.map(async (version) => ({ ...version, outputVideo: version.outputVideo ? await resolveAsset(version.outputVideo) : undefined }))),
    ]);
    return { ...project, sourceVideo, productImages, frames, keyframes, voiceovers, voiceReference, bgm, generatedVideos, outputVideo, versions };
}

export async function loadVideoFissionWorkspace(): Promise<VideoFissionWorkspace> {
    const stored = normalizeWorkspace(await store.getItem<unknown>(WORKSPACE_KEY).catch(() => null));
    return {
        ...stored,
        projects: await Promise.all(stored.projects.map(hydrateProject)),
        materials: await Promise.all(stored.materials.map(async (material) => ({ ...material, asset: await resolveAsset(material.asset) }))),
    };
}

export async function saveVideoFissionWorkspace(workspace: VideoFissionWorkspace): Promise<void> {
    await store.setItem(WORKSPACE_KEY, { ...workspace, updatedAt: Date.now() });
}

export async function clearVideoFissionWorkspace(): Promise<void> {
    await store.removeItem(WORKSPACE_KEY);
}








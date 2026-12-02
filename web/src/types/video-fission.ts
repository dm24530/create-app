import type { VideoGenerationTask } from "@/services/api/video";

export type VideoFissionStage = "setup" | "analyzed" | "design_ready" | "generating" | "ready" | "failed";
export type VideoFissionTimelineMode = "reference-locked" | "voice-driven";

export type VideoFissionAssetKind =
    | "source_video"
    | "product_image"
    | "frame"
    | "keyframe"
    | "generated_video"
    | "output_video"
    | "voice_reference"
    | "voiceover"
    | "bgm"
    | "logo"
    | "material_video";

export type VideoFissionAsset = {
    id: string;
    kind: VideoFissionAssetKind;
    name: string;
    mimeType: string;
    url: string;
    storageKey?: string;
    width?: number;
    height?: number;
    durationMs?: number;
    bytes?: number;
    createdAt: number;
};

export type VideoFissionBrief = {
    productName: string;
    description: string;
    sellingPoints: string[];
    targetAudience: string;
    platform: string;
    tone: string;
    extraRequirements: string;
};

export type VideoFissionShotRole = "hook" | "pain" | "proof" | "product" | "scenario" | "offer" | "cta";

export type VideoFissionShotStatus = "draft" | "queued" | "generating" | "ready" | "failed";

export type VideoFissionSubtitleStyle = "clean" | "bold" | "yellow-highlight" | "karaoke";

export type VideoFissionTransition = "none" | "fade" | "slide-left" | "zoom";

export type VideoFissionShot = {
    id: string;
    index: number;
    start: number;
    sourceStart?: number;
    duration: number;
    role: VideoFissionShotRole;
    description: string;
    voiceover: string;
    onScreenText: string;
    prompt: string;
    negativePrompt: string;
    frameAssetId?: string;
    keyframeAssetId?: string;
    voiceoverAssetId?: string;
    audioDurationMs?: number;
    subtitleStyle?: VideoFissionSubtitleStyle;
    transition?: VideoFissionTransition;
    locked: boolean;
    status: VideoFissionShotStatus;
    generatedAssetId?: string;
    error?: string;
    task?: VideoGenerationTask;
};

export type VideoFissionSourceShot = {
    index: number;
    start: number;
    sourceStart?: number;
    duration: number;
};

export type VideoFissionAnalysis = {
    durationMs: number;
    width: number;
    height: number;
    shotCount: number;
    summary: string;
    sourceShots: VideoFissionSourceShot[];
};

export type VideoFissionDesignDoc = {
    id: string;
    revision: number;
    title: string;
    summary: string;
    hook: string;
    visualStyle: string;
    voiceoverStyle: string;
    shots: VideoFissionShot[];
    createdAt: number;
};

export type VideoFissionRenderSettings = {
    aspect: "9:16" | "1:1" | "16:9";
    resolution: "720p" | "1080p";
    fps: 24 | 30;
    transition: VideoFissionTransition;
    endCardEnabled: boolean;
    endCardText: string;
    aigcDisclosure: boolean;
};

export type VideoFissionVoiceStyle = {
    enabled: boolean;
    referenceAssetId?: string;
    referenceDurationMs?: number;
    detectedPitchHz?: number;
    detectedEnergy?: number;
    detectedBrightness?: number;
    pitchSemitones: number;
    speedFactor: number;
    bassDb: number;
    trebleDb: number;
};

export type VideoFissionAudioSettings = {
    bgmAssetId?: string;
    bgmVolume: number;
    bgmFadeInSec: number;
    bgmFadeOutSec: number;
    bgmLoop: boolean;
    voiceoverEnabled: boolean;
    subtitleEnabled: boolean;
};

export type VideoFissionBudget = {
    maxCost: number;
    currency: string;
    unitShotCost?: number;
};

export type VideoFissionVersion = {
    id: string;
    name: string;
    designDoc: VideoFissionDesignDoc;
    outputVideo?: VideoFissionAsset;
    renderSettings: VideoFissionRenderSettings;
    audioSettings: VideoFissionAudioSettings;
    createdAt: number;
    updatedAt: number;
};

export type VideoFissionTaskType = "video" | "audio" | "keyframe" | "render" | "batch";

export type VideoFissionTaskStatus = "queued" | "running" | "completed" | "failed" | "canceled";

export type VideoFissionTask = {
    id: string;
    type: VideoFissionTaskType;
    status: VideoFissionTaskStatus;
    versionId?: string;
    shotId?: string;
    model?: string;
    provider?: string;
    task?: VideoGenerationTask;
    progress?: number;
    error?: string;
    createdAt: number;
    updatedAt: number;
};

export type VideoFissionQualityIssue = {
    severity: "error" | "warning" | "info";
    code: string;
    message: string;
    shotId?: string;
    action?: "regenerate-shot" | "generate-audio" | "fix-text" | "confirm-fact" | "render";
};

export type VideoFissionQualityReport = {
    status: "pass" | "warning" | "fail";
    issues: VideoFissionQualityIssue[];
    checkedAt: number;
    outputVerified?: boolean;
};

export type VideoFissionComplianceReport = {
    status: "pass" | "warning" | "fail";
    issues: VideoFissionQualityIssue[];
    checkedAt: number;
    disclosurePresent: boolean;
};

export type VideoFissionAbVariant = {
    id: string;
    label: string;
    hookOverride: string;
    subtitleStyle: VideoFissionSubtitleStyle;
    bgmMood: string;
    enabled: boolean;
};

export type VideoFissionMaterial = {
    id: string;
    kind: "product_image" | "reference_video" | "bgm" | "logo";
    name: string;
    asset: VideoFissionAsset;
    tags: string[];
    createdAt: number;
};

export type VideoFissionProject = {
    id: string;
    userId: number;
    name: string;
    stage: VideoFissionStage;
    timelineMode: VideoFissionTimelineMode;
    brief: VideoFissionBrief;
    sourceVideo?: VideoFissionAsset;
    productImages: VideoFissionAsset[];
    frames: VideoFissionAsset[];
    keyframes: VideoFissionAsset[];
    voiceovers: VideoFissionAsset[];
    voiceReference?: VideoFissionAsset;
    bgm?: VideoFissionAsset;
    analysis?: VideoFissionAnalysis;
    designDoc?: VideoFissionDesignDoc;
    versions: VideoFissionVersion[];
    activeVersionId?: string;
    generatedVideos: VideoFissionAsset[];
    outputVideo?: VideoFissionAsset;
    textModel?: string;
    imageModel?: string;
    videoModel?: string;
    audioModel?: string;
    renderSettings: VideoFissionRenderSettings;
    audioSettings: VideoFissionAudioSettings;
    voiceStyle: VideoFissionVoiceStyle;
    budget: VideoFissionBudget;
    tasks: VideoFissionTask[];
    quality?: VideoFissionQualityReport;
    compliance?: VideoFissionComplianceReport;
    abVariants: VideoFissionAbVariant[];
    templateId?: string;
    createdAt: number;
    updatedAt: number;
};

export type VideoFissionWorkspace = {
    version: number;
    projects: VideoFissionProject[];
    materials: VideoFissionMaterial[];
    activeProjectId?: string;
    updatedAt: number;
};

export type VideoFissionDesignPatch = Partial<Pick<VideoFissionDesignDoc, "title" | "summary" | "hook" | "visualStyle" | "voiceoverStyle">>;

export type VideoFissionShotPatch = Partial<Pick<VideoFissionShot,
    "role" | "description" | "voiceover" | "onScreenText" | "prompt" | "negativePrompt" | "locked" | "duration" |
    "keyframeAssetId" | "voiceoverAssetId" | "audioDurationMs" | "subtitleStyle" | "transition"
>>;








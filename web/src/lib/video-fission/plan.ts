import { nanoid } from "nanoid";

import type {
    VideoFissionBrief,
    VideoFissionDesignDoc,
    VideoFissionProject,
    VideoFissionShot,
    VideoFissionShotRole,
    VideoFissionWorkspace,
} from "@/types/video-fission";

export type PlannedShot = {
    index: number;
    start: number;
    duration: number;
};

const MAX_SHOTS = 8;
const MIN_SHOT_SEC = 1.1;

const roleOrder: VideoFissionShotRole[] = ["hook", "pain", "proof", "product", "scenario", "offer", "cta"];

export const roleLabels: Record<VideoFissionShotRole, string> = {
    hook: "开场钩子",
    pain: "痛点共鸣",
    proof: "效果证明",
    product: "商品展示",
    scenario: "使用场景",
    offer: "利益点",
    cta: "行动引导",
};

export function createEmptyBrief(): VideoFissionBrief {
    return {
        productName: "",
        description: "",
        sellingPoints: [],
        targetAudience: "",
        platform: "抖音 / 小红书 / 视频号",
        tone: "真实、口语、节奏快",
        extraRequirements: "",
    };
}

export function createDefaultRenderSettings(): VideoFissionProject["renderSettings"] {
    return { aspect: "9:16", resolution: "1080p", fps: 30, transition: "fade", endCardEnabled: true, endCardText: "收藏 · 查看详情", aigcDisclosure: true };
}

export function createDefaultAudioSettings(): VideoFissionProject["audioSettings"] {
    return { bgmVolume: 0.18, bgmFadeInSec: 1, bgmFadeOutSec: 1.5, bgmLoop: true, voiceoverEnabled: true, subtitleEnabled: true };
}

export function createDefaultVoiceStyle(): VideoFissionProject["voiceStyle"] {
    return { enabled: false, pitchSemitones: 0, speedFactor: 1, bassDb: 0, trebleDb: 0 };
}

export function createDefaultBudget(): VideoFissionProject["budget"] {
    return { maxCost: 20, currency: "CNY" };
}

export function createDefaultAbVariants(): VideoFissionProject["abVariants"] {
    return [
        { id: nanoid(), label: "A · 结果先行", hookOverride: "", subtitleStyle: "bold", bgmMood: "energetic", enabled: true },
        { id: nanoid(), label: "B · 痛点先行", hookOverride: "", subtitleStyle: "yellow-highlight", bgmMood: "warm", enabled: false },
    ];
}

export function createEmptyWorkspace(): VideoFissionWorkspace {
    return { version: 1, projects: [], materials: [], updatedAt: Date.now() };
}

export function createEmptyProject(userId = 0, name = "未命名视频裂变"): VideoFissionProject {
    const now = Date.now();
    return {
        id: nanoid(),
        userId,
        name,
        stage: "setup",
        timelineMode: "reference-locked",
        brief: createEmptyBrief(),
        productImages: [],
        frames: [],
        keyframes: [],
        voiceovers: [],
        versions: [],
        generatedVideos: [],
        renderSettings: createDefaultRenderSettings(),
        audioSettings: createDefaultAudioSettings(),
        voiceStyle: createDefaultVoiceStyle(),
        budget: createDefaultBudget(),
        tasks: [],
        abVariants: createDefaultAbVariants(),
        createdAt: now,
        updatedAt: now,
    };
}

export function splitFacts(value: string): string[] {
    return Array.from(new Set(value
        .split(/[\n,，;；、]+/)
        .map((item) => item.trim())
        .filter(Boolean)))
        .slice(0, 12);
}

export function videoSizeForSource(width: number, height: number) {
    const ratio = Math.max(1, width || 9) / Math.max(1, height || 16);
    return ratio < 0.82 ? "9:16" : ratio > 1.2 ? "16:9" : "1:1";
}

export function formatClock(seconds: number): string {
    const safe = Math.max(0, Number(seconds) || 0);
    const minutes = Math.floor(safe / 60);
    const rest = safe - minutes * 60;
    return `${String(minutes).padStart(2, "0")}:${rest.toFixed(1).padStart(4, "0")}`;
}

const round1 = (value: number) => Math.round(value * 10) / 10;

export function shotPlanFromCuts(cuts: number[], totalDuration: number, options?: { maxShots?: number; minShotSec?: number }): PlannedShot[] {
    if (!Number.isFinite(totalDuration) || totalDuration <= 0) return [];
    const maxShots = Math.max(1, Math.min(MAX_SHOTS, options?.maxShots ?? MAX_SHOTS));
    const minShotSec = options?.minShotSec ?? MIN_SHOT_SEC;
    const inner = Array.from(new Set(cuts
        .filter((value) => Number.isFinite(value) && value > 0 && value < totalDuration)
        .sort((left, right) => left - right)));
    const boundaries = [0, ...inner, totalDuration];
    const segments: number[] = [];
    for (let index = 1; index < boundaries.length; index += 1) {
        segments.push(boundaries[index] - boundaries[index - 1]);
    }
    const merged: number[] = [];
    for (const duration of segments) {
        if (duration < minShotSec && merged.length) merged[merged.length - 1] += duration;
        else merged.push(duration);
    }
    if (merged.length > 1 && merged[0] < minShotSec) {
        merged[1] += merged[0];
        merged.shift();
    }
    while (merged.length > maxShots) {
        let shortest = 0;
        for (let index = 1; index < merged.length; index += 1) {
            if (merged[index] < merged[shortest]) shortest = index;
        }
        if (shortest === 0) {
            merged[1] += merged[0];
            merged.splice(0, 1);
        } else if (shortest === merged.length - 1 || merged[shortest - 1] <= merged[shortest + 1]) {
            merged[shortest - 1] += merged[shortest];
            merged.splice(shortest, 1);
        } else {
            merged[shortest + 1] += merged[shortest];
            merged.splice(shortest, 1);
        }
    }
    let start = 0;
    return merged.map((duration, index) => {
        const shot = { index: index + 1, start: round1(start), duration: round1(duration) };
        start += duration;
        return shot;
    });
}

export function buildUniformShotPlan(totalDuration: number, maxShots = 6): PlannedShot[] {
    if (!Number.isFinite(totalDuration) || totalDuration <= 0) return [];
    const target = Math.max(1, Math.min(maxShots, Math.round(totalDuration / 3)));
    const duration = totalDuration / target;
    return Array.from({ length: target }, (_, index) => ({
        index: index + 1,
        start: round1(index * duration),
        duration: round1(duration),
    }));
}

export function roleForShot(index: number, count: number): VideoFissionShotRole {
    if (count <= 1) return "product";
    if (index === 0) return "hook";
    if (index === count - 1) return "cta";
    if (index === 1 && count >= 4) return "pain";
    if (index === count - 2 && count >= 5) return "offer";
    return roleOrder[2 + ((index - 2) % 3)];
}

function fallbackDescription(brief: VideoFissionBrief, role: VideoFissionShotRole, index: number) {
    const product = brief.productName.trim() || "商品";
    const proof = brief.sellingPoints[0] || "核心卖点";
    const second = brief.sellingPoints[1] || proof;
    const descriptions: Record<VideoFissionShotRole, string> = {
        hook: `用参考片同款节奏开场，第一秒直接展示${product}最抓眼的使用结果。`,
        pain: `贴近${brief.targetAudience || "目标用户"}的真实困扰，用生活化画面引出${product}。`,
        proof: `用近景动作和可见细节证明${proof}，避免只靠口播描述。`,
        product: `商品主体居中展示，保持原图外观、包装和 Logo 不变。`,
        scenario: `把${product}放进真实使用场景，展示${second}。`,
        offer: `集中呈现利益点和购买理由，画面简洁、信息不拥挤。`,
        cta: `收束到明确行动，保留商品主体和一句短 CTA。`,
    };
    return `${descriptions[role]} 参考镜头 ${index + 1} 的构图、运动方向和切点。`;
}

function fallbackVoiceover(brief: VideoFissionBrief, role: VideoFissionShotRole) {
    const product = brief.productName.trim() || "它";
    const sellingPoint = brief.sellingPoints[0] || brief.description || "核心卖点";
    const lines: Record<VideoFissionShotRole, string> = {
        hook: `先别划走，${product}这个效果真的有点明显。`,
        pain: brief.targetAudience ? `如果你也是${brief.targetAudience}，这个场景应该很熟。` : `这种麻烦，平时真的很难绕开。`,
        proof: `直接看细节：${sellingPoint}。`,
        product: `${product}，外观和质感一眼就能看出来。`,
        scenario: `放在日常场景里，用起来更直接。`,
        offer: `${sellingPoint}，这就是我推荐它的原因。`,
        cta: `想要同款，先收藏再看详情。`,
    };
    return lines[role];
}

export function createFallbackDesignDoc(input: {
    brief: VideoFissionBrief;
    plan: PlannedShot[];
    frameAssetIds?: string[];
    summary?: string;
}): VideoFissionDesignDoc {
    const { brief, plan } = input;
    const shots: VideoFissionShot[] = plan.map((shot, index) => {
        const role = roleForShot(index, plan.length);
        const description = fallbackDescription(brief, role, index);
        const voiceover = fallbackVoiceover(brief, role);
        return {
            id: nanoid(),
            index: shot.index,
            start: shot.start,
            sourceStart: shot.start,
            duration: shot.duration,
            role,
            description,
            voiceover,
            onScreenText: index === 0
                ? (brief.sellingPoints[0] || brief.productName || "先看这个")
                : index === plan.length - 1
                    ? "收藏 · 查看详情"
                    : (brief.sellingPoints[index % Math.max(1, brief.sellingPoints.length)] || ""),
            prompt: `${description} 竖屏短视频，真实手机拍摄质感，商品外观严格参考商品图，画面无文字、无新增 Logo、无水印。镜头时长约 ${shot.duration.toFixed(1)} 秒。`,
            negativePrompt: "不要改变商品颜色和包装，不要新增文字，不要新增 Logo，不要水印，不要畸形手部，不要低清晰度。",
            frameAssetId: input.frameAssetIds?.[index],
            locked: false,
            status: "draft",
        };
    });
    return {
        id: nanoid(),
        revision: 1,
        title: `${brief.productName || "商品"} · 结构复刻方案`,
        summary: input.summary || `按参考片的 ${plan.length} 个镜头节奏，将画面主体替换为当前商品，并保持原有切点和信息推进方式。`,
        hook: shots[0]?.voiceover || "",
        visualStyle: brief.tone || "真实、口语、快节奏",
        voiceoverStyle: "短句、口语化、每镜只讲一个信息点",
        shots,
        createdAt: Date.now(),
    };
}

export function normalizeRole(value: unknown, index: number, count: number): VideoFissionShotRole {
    const role = String(value || "").trim().toLowerCase();
    if (["hook", "pain", "proof", "product", "scenario", "offer", "cta"].includes(role)) return role as VideoFissionShotRole;
    return roleForShot(index, count);
}

export function normalizeDesignDoc(raw: unknown, input: {
    brief: VideoFissionBrief;
    plan: PlannedShot[];
    frameAssetIds?: string[];
}): VideoFissionDesignDoc {
    const fallback = createFallbackDesignDoc(input);
    if (!raw || typeof raw !== "object") return fallback;
    const record = raw as Record<string, unknown>;
    const rawShots = Array.isArray(record.shots) ? record.shots : [];
    const shots = input.plan.map((plan, index) => {
        const candidate = rawShots[index] && typeof rawShots[index] === "object" ? rawShots[index] as Record<string, unknown> : {};
        const base = fallback.shots[index];
        const role = normalizeRole(candidate.role, index, input.plan.length);
        return {
            ...base,
            role,
            description: String(candidate.description || base.description).trim().slice(0, 1200),
            voiceover: String(candidate.voiceover || base.voiceover).trim().slice(0, 600),
            onScreenText: String(candidate.onScreenText || candidate.on_screen_text || base.onScreenText).trim().slice(0, 160),
            prompt: String(candidate.prompt || base.prompt).trim().slice(0, 2400),
            negativePrompt: String(candidate.negativePrompt || candidate.negative_prompt || base.negativePrompt).trim().slice(0, 1200),
            start: plan.start,
            sourceStart: plan.start,
            duration: plan.duration,
            frameAssetId: base.frameAssetId,
            locked: false,
            status: "draft" as const,
        };
    });
    return {
        ...fallback,
        revision: 1,
        title: String(record.title || fallback.title).trim().slice(0, 120),
        summary: String(record.summary || fallback.summary).trim().slice(0, 1200),
        hook: String(record.hook || shots[0]?.voiceover || "").trim().slice(0, 600),
        visualStyle: String(record.visualStyle || record.visual_style || fallback.visualStyle).trim().slice(0, 500),
        voiceoverStyle: String(record.voiceoverStyle || record.voiceover_style || fallback.voiceoverStyle).trim().slice(0, 500),
        shots,
        createdAt: Date.now(),
    };
}

export function updateDesignShot(doc: VideoFissionDesignDoc, shotId: string, patch: Partial<VideoFissionShot>): VideoFissionDesignDoc {
    return {
        ...doc,
        revision: doc.revision + 1,
        shots: doc.shots.map((shot) => shot.id === shotId ? { ...shot, ...patch, id: shot.id, index: shot.index } : shot),
    };
}

export function designDocSnapshot(doc: VideoFissionDesignDoc): string {
    return JSON.stringify({
        title: doc.title,
        summary: doc.summary,
        hook: doc.hook,
        visualStyle: doc.visualStyle,
        voiceoverStyle: doc.voiceoverStyle,
        shots: doc.shots.map((shot) => ({
            index: shot.index,
            duration: shot.duration,
            role: shot.role,
            description: shot.description,
            voiceover: shot.voiceover,
            onScreenText: shot.onScreenText,
            prompt: shot.prompt,
            negativePrompt: shot.negativePrompt,
        })),
    });
}






import { describe, expect, it } from "vitest";

import {
    buildUniformShotPlan,
    createFallbackDesignDoc,
    normalizeDesignDoc,
    shotPlanFromCuts,
    splitFacts,
    videoSizeForSource,
} from "@/lib/video-fission/plan";

const brief = {
    productName: "便携榨汁杯",
    description: "通勤可用的便携榨汁杯",
    sellingPoints: ["一杯鲜榨", "可拆洗", "适合通勤"],
    targetAudience: "上班族",
    platform: "抖音",
    tone: "真实口语",
    extraRequirements: "",
};

describe("video fission shot planning", () => {
    it("keeps source cuts, merges tiny fragments and caps the shot count", () => {
        const plan = shotPlanFromCuts([0.2, 2, 2.4, 5, 5.2, 8, 11, 14, 17, 20, 23, 26, 29], 30, { maxShots: 8 });
        expect(plan).toHaveLength(8);
        expect(plan[0]).toMatchObject({ index: 1, start: 0 });
        expect(plan.every((shot) => shot.duration >= 1.1)).toBe(true);
        expect(plan.at(-1)!.start + plan.at(-1)!.duration).toBeCloseTo(30, 1);
    });

    it("builds a usable uniform plan when no scene cut is detected", () => {
        const plan = buildUniformShotPlan(12, 6);
        expect(plan).toHaveLength(4);
        expect(plan.map((shot) => shot.duration)).toEqual([3, 3, 3, 3]);
    });

    it("chooses the output ratio from the source video", () => {
        expect(videoSizeForSource(720, 1280)).toBe("9:16");
        expect(videoSizeForSource(1920, 1080)).toBe("16:9");
        expect(videoSizeForSource(1080, 1080)).toBe("1:1");
    });

    it("splits user facts from mixed separators", () => {
        expect(splitFacts("一杯鲜榨，可拆洗\n适合通勤、一杯鲜榨")).toEqual(["一杯鲜榨", "可拆洗", "适合通勤"]);
    });
});

describe("video fission design normalization", () => {
    it("always preserves the source shot timings even when the model changes them", () => {
        const plan = shotPlanFromCuts([3, 6], 9, { maxShots: 8 });
        const doc = normalizeDesignDoc({
            title: "测试方案",
            shots: [
                { role: "hook", start: 99, duration: 99, description: "第一镜", voiceover: "开场", onScreenText: "先看", prompt: "p1" },
                { role: "product", start: 99, duration: 99, description: "第二镜", voiceover: "商品", onScreenText: "商品", prompt: "p2" },
                { role: "cta", start: 99, duration: 99, description: "第三镜", voiceover: "行动", onScreenText: "收藏", prompt: "p3" },
            ],
        }, { brief, plan, frameAssetIds: ["f1", "f2", "f3"] });
        expect(doc.shots.map((shot) => shot.start)).toEqual(plan.map((shot) => shot.start));
        expect(doc.shots.map((shot) => shot.duration)).toEqual(plan.map((shot) => shot.duration));
        expect(doc.shots.map((shot) => shot.frameAssetId)).toEqual(["f1", "f2", "f3"]);
        expect(doc.shots[0].locked).toBe(false);
    });

    it("creates a fallback design with hook and CTA", () => {
        const plan = shotPlanFromCuts([2, 4, 6], 8, { maxShots: 8 });
        const doc = createFallbackDesignDoc({ brief, plan });
        expect(doc.shots).toHaveLength(4);
        expect(doc.shots[0].role).toBe("hook");
        expect(doc.shots.at(-1)!.role).toBe("cta");
        expect(doc.shots.every((shot) => shot.prompt.length > 0)).toBe(true);
    });
});

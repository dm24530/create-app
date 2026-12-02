import { describe, expect, it } from "vitest";

import { buildAssSubtitles, buildSplitAudioPlan } from "@/lib/video-fission/audio";
import { budgetGate } from "@/lib/video-fission/budget";
import { scanVideoFissionCompliance } from "@/lib/video-fission/compliance";
import { addMaterial } from "@/lib/video-fission/materials";
import { createEmptyProject, createEmptyWorkspace, createFallbackDesignDoc } from "@/lib/video-fission/plan";
import { runVideoFissionQc } from "@/lib/video-fission/qc";
import { applyTemplateToDesign, builtInVideoFissionTemplates } from "@/lib/video-fission/templates";
import { deriveVoiceStyleFromAnalysis } from "@/services/video-fission/voice-style";
import { createTask, updateTask } from "@/lib/video-fission/tasks";
import { applyAbVariant, createVersionFromDesign, duplicateVersion, enabledAbVariants } from "@/lib/video-fission/versions";

function projectWithDesign() {
    const project = createEmptyProject(1, "测试项目");
    const design = createFallbackDesignDoc({ brief: project.brief, plan: [{ index: 1, start: 0, duration: 3 }, { index: 2, start: 3, duration: 3 }] });
    return { ...project, designDoc: design };
}

describe("video fission versions and A/B", () => {
    it("duplicates a design version without carrying the output", () => {
        const project = projectWithDesign();
        const version = createVersionFromDesign({ name: "A", designDoc: project.designDoc!, renderSettings: project.renderSettings, audioSettings: project.audioSettings });
        const output = { id: "o", kind: "output_video" as const, name: "out", mimeType: "video/mp4", url: "blob:o", createdAt: 1 };
        const duplicate = duplicateVersion({ ...version, outputVideo: output });
        expect(duplicate.id).not.toBe(version.id);
        expect(duplicate.outputVideo).toBeUndefined();
        expect(duplicate.designDoc.shots).toEqual(version.designDoc.shots);
    });

    it("applies an enabled A/B hook and style", () => {
        const project = projectWithDesign();
        const variant = project.abVariants[0];
        const next = applyAbVariant(project.designDoc!, { ...variant, enabled: true, hookOverride: "新钩子" });
        expect(next.shots[0].voiceover).toBe("新钩子");
        expect(next.shots[0].subtitleStyle).toBe(variant.subtitleStyle);
        expect(enabledAbVariants([{ ...variant, enabled: true }, { ...project.abVariants[1], enabled: false }])).toHaveLength(1);
    });
});

describe("video fission governance", () => {
    it("blocks a batch above the configured budget", () => {
        const gate = budgetGate({ maxCost: 10, currency: "CNY", unitShotCost: 3 }, 5);
        expect(gate.ok).toBe(false);
        expect(gate.estimate.totalCost).toBe(15);
    });

    it("detects prohibited copy and missing AIGC disclosure", () => {
        const project = projectWithDesign();
        project.brief.sellingPoints = ["全网最低", "100%有效"];
        project.renderSettings.aigcDisclosure = false;
        const report = scanVideoFissionCompliance(project);
        expect(report.status).toBe("fail");
        expect(report.issues.some((issue) => issue.code === "missing-aigc-disclosure")).toBe(true);
    });

    it("fails QC when shots are not ready", () => {
        const project = projectWithDesign();
        const report = runVideoFissionQc(project);
        expect(report.status).toBe("fail");
        expect(report.issues.some((issue) => issue.code === "shot-not-ready")).toBe(true);
    });
});

describe("video fission tasks, materials and templates", () => {
    it("updates a task status", () => {
        const task = createTask({ type: "video", shotId: "s1", model: "m" });
        const next = updateTask([task], task.id, { status: "completed", progress: 100 });
        expect(next[0].status).toBe("completed");
        expect(next[0].progress).toBe(100);
    });

    it("adds a reusable material", () => {
        const workspace = addMaterial(createEmptyWorkspace(), {
            kind: "product_image",
            name: "商品图",
            asset: { id: "a", kind: "product_image", name: "a.png", mimeType: "image/png", url: "blob:a", createdAt: 1 },
            tags: ["test"],
        });
        expect(workspace.materials).toHaveLength(1);
    });

    it("deduplicates the same stored material", () => {
        const base = addMaterial(createEmptyWorkspace(), {
            kind: "product_image", name: "商品图", tags: ["a"],
            asset: { id: "a", kind: "product_image", name: "a.png", mimeType: "image/png", url: "blob:a", storageKey: "image:1", createdAt: 1 },
        });
        const next = addMaterial(base, {
            kind: "product_image", name: "新名字", tags: ["b"],
            asset: { id: "b", kind: "product_image", name: "b.png", mimeType: "image/png", url: "blob:b", storageKey: "image:1", createdAt: 2 },
        });
        expect(next.materials).toHaveLength(1);
        expect(next.materials[0].name).toBe("新名字");
        expect(next.materials[0].tags).toEqual(["a", "b"]);
    });

    it("applies a structure template", () => {
        const project = projectWithDesign();
        const next = applyTemplateToDesign(project.designDoc!, builtInVideoFissionTemplates[1].id);
        expect(next.shots[1].role).toBe("pain");
        expect(next.revision).toBe(project.designDoc!.revision + 1);
    });
});

describe("video fission audio planning", () => {
    it("builds timed subtitles and voiceover plans", () => {
        const project = projectWithDesign();
        project.designDoc!.shots[0].onScreenText = "第一句";
        project.designDoc!.shots[1].onScreenText = "第二句";
        project.designDoc!.shots[0].voiceover = "旁白一";
        const plan = buildSplitAudioPlan(project);
        expect(plan.subtitles).toHaveLength(2);
        expect(plan.subtitles[1].startMs).toBe(3000);
        expect(plan.voiceovers[0].text).toBe("旁白一");
        expect(plan.ass).toContain("Dialogue:");
    });

    it("derives local voice style controls from reference analysis", () => {
        const style = deriveVoiceStyleFromAnalysis({ durationMs: 5000, pitchHz: 230, energy: 0.08, brightness: 0.24 });
        expect(style.pitchSemitones).toBeGreaterThan(0);
        expect(style.bassDb).toBeGreaterThan(0);
        expect(style.trebleDb).toBeGreaterThan(0);
    });

    it("builds approximate karaoke timing from cue duration", () => {
        const ass = buildAssSubtitles([{ index: 1, startMs: 0, endMs: 2000, text: "测试", style: "karaoke" }]);
        expect(ass).toContain("{\\k100}");
    });
});




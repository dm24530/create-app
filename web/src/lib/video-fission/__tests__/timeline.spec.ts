import { describe, expect, it } from "vitest";

import { createFallbackDesignDoc, createEmptyProject } from "@/lib/video-fission/plan";
import { estimateSpeechSeconds, reflowShotsForVoice, resolvedVoiceSeconds, speechEndMs, voiceTimelineError } from "@/lib/video-fission/timeline";

describe("voice-driven video timeline", () => {
    it("estimates Chinese narration close to the author fallback", () => {
        const seconds = estimateSpeechSeconds("这是一段十四个字的商品旁白。");
        expect(seconds).toBeGreaterThan(3);
        expect(seconds).toBeLessThan(6);
    });

    it("reflows shots from actual voice duration plus breathing gap", () => {
        const project = createEmptyProject(1, "t");
        const doc = createFallbackDesignDoc({ brief: project.brief, plan: [{ index: 1, start: 0, duration: 3 }, { index: 2, start: 3, duration: 3 }] });
        doc.shots[0].voiceover = "第一镜";
        doc.shots[0].audioDurationMs = 4200;
        doc.shots[1].voiceover = "第二镜";
        doc.shots[1].audioDurationMs = 1700;
        const result = reflowShotsForVoice(doc.shots, "voice-driven");
        expect(result.shots[0].duration).toBe(4.65);
        expect(result.shots[1].start).toBe(4.65);
        expect(result.shots[1].duration).toBe(2.15);
        expect(result.shots[1].sourceStart).toBe(3);
    });

    it("keeps reference cuts fixed and reports overflow", () => {
        const project = createEmptyProject(1, "t");
        const doc = createFallbackDesignDoc({ brief: project.brief, plan: [{ index: 1, start: 0, duration: 3 }, { index: 2, start: 3, duration: 3 }] });
        doc.shots[0].audioDurationMs = 3800;
        const result = reflowShotsForVoice(doc.shots, "reference-locked");
        expect(result.shots[0].duration).toBe(3);
        expect(result.overflowShotIds).toEqual([doc.shots[0].id]);
        expect(voiceTimelineError(doc.shots[0])).toContain("超过锁定镜头");
    });

    it("ends subtitles at actual speech, not the padded shot tail", () => {
        const project = createEmptyProject(1, "t");
        const doc = createFallbackDesignDoc({ brief: project.brief, plan: [{ index: 1, start: 0, duration: 5 }] });
        doc.shots[0].audioDurationMs = 3200;
        expect(speechEndMs(doc.shots[0])).toBe(3200);
        expect(resolvedVoiceSeconds(doc.shots[0])).toBe(3.2);
    });
});


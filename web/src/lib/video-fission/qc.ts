import type { VideoFissionProject, VideoFissionQualityIssue, VideoFissionQualityReport } from "@/types/video-fission";
import { scanVideoFissionCompliance } from "@/lib/video-fission/compliance";
import { voiceTimelineError } from "@/lib/video-fission/timeline";

export function runVideoFissionQc(project: VideoFissionProject): VideoFissionQualityReport {
    const issues: VideoFissionQualityIssue[] = [];
    const shots = project.designDoc?.shots || [];
    if (!shots.length) issues.push({ severity: "error", code: "missing-design", message: "缺少设计文档", action: "fix-text" });
    for (const shot of shots) {
        if (shot.status !== "ready") issues.push({ severity: "error", code: "shot-not-ready", message: `第 ${shot.index} 镜尚未生成`, shotId: shot.id, action: "regenerate-shot" });
        if (!shot.onScreenText.trim()) issues.push({ severity: "warning", code: "empty-caption", message: `第 ${shot.index} 镜没有屏幕文案`, shotId: shot.id, action: "fix-text" });
        if (project.audioSettings.voiceoverEnabled && !shot.voiceover.trim()) issues.push({ severity: "warning", code: "empty-voiceover", message: `第 ${shot.index} 镜没有旁白`, shotId: shot.id, action: "generate-audio" });
        if (shot.voiceoverAssetId && shot.audioDurationMs && shot.audioDurationMs > shot.duration * 1000 + 300) {
            issues.push({ severity: "warning", code: "voiceover-overflow", message: `第 ${shot.index} 镜旁白超过镜头时长`, shotId: shot.id, action: "generate-audio" });
        }
        if (shot.onScreenText.length > 24) issues.push({ severity: "warning", code: "caption-overflow", message: `第 ${shot.index} 镜屏幕文案可能超长`, shotId: shot.id, action: "fix-text" });
    }
    const compliance = scanVideoFissionCompliance(project);
    issues.push(...compliance.issues);
    const status = issues.some((issue) => issue.severity === "error") ? "fail" : issues.length ? "warning" : "pass";
    return { status, issues, checkedAt: Date.now(), outputVerified: Boolean(project.outputVideo) };
}


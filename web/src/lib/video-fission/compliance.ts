import type { VideoFissionComplianceReport, VideoFissionProject } from "@/types/video-fission";

const prohibitedRules: Array<{ pattern: RegExp; message: string }> = [
    { pattern: /全网最低|最低价|史上最低/, message: "禁止使用无法验证的绝对低价表述" },
    { pattern: /行业第一|全国第一|排名第一|销量第一|第一品牌|第一选择|唯一选择|顶级|国家级/, message: "禁止使用无依据的排名或权威背书" },
    { pattern: /100%|百分百|绝对|永久/, message: "禁止使用绝对化承诺" },
    { pattern: /根治|包治|药到病除/, message: "禁止使用医疗功效承诺" },
    { pattern: /零风险|无风险|稳赚/, message: "禁止使用收益或风险保证" },
];

export function scanVideoFissionCompliance(project: VideoFissionProject): VideoFissionComplianceReport {
    const text = [
        project.brief.description,
        ...project.brief.sellingPoints,
        ...(project.designDoc?.shots.flatMap((shot) => [shot.voiceover, shot.onScreenText, shot.description]) || []),
    ].join("\n");
    const issues: VideoFissionComplianceReport["issues"] = [];
    for (const rule of prohibitedRules) {
        if (rule.pattern.test(text)) {
            issues.push({ severity: "error", code: "prohibited-advertising-copy", message: rule.message, action: "fix-text" });
        }
    }
    if (!project.renderSettings.aigcDisclosure) {
        issues.push({ severity: "warning", code: "missing-aigc-disclosure", message: "未开启 AIGC 显式标识", action: "render" });
    }
    const status = issues.some((issue) => issue.severity === "error") ? "fail" : issues.length ? "warning" : "pass";
    return { status, issues, checkedAt: Date.now(), disclosurePresent: project.renderSettings.aigcDisclosure };
}


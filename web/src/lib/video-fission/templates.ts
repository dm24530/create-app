import type { VideoFissionDesignDoc, VideoFissionShotRole } from "@/types/video-fission";

export type VideoFissionTemplate = {
    id: string;
    name: string;
    description: string;
    roles: VideoFissionShotRole[];
    hookGuidance: string;
    voiceoverGuidance: string;
};

export const builtInVideoFissionTemplates: VideoFissionTemplate[] = [
    { id: "fast-hook", name: "快钩子带货", description: "1 秒给结果，随后快速证明和收口", roles: ["hook", "proof", "product", "offer", "cta"], hookGuidance: "先给最直观的结果，不要自我介绍", voiceoverGuidance: "短句、快节奏、每镜一个信息" },
    { id: "pain-solution", name: "痛点解决", description: "先放大真实麻烦，再给出商品方案", roles: ["hook", "pain", "product", "proof", "cta"], hookGuidance: "用用户正在经历的具体麻烦开场", voiceoverGuidance: "先共情，再给具体解决动作" },
    { id: "proof-heavy", name: "证据证明", description: "细节、对比、场景连续证明", roles: ["hook", "proof", "product", "proof", "offer", "cta"], hookGuidance: "直接展示肉眼可见的差异", voiceoverGuidance: "少形容词，多动作和细节" },
    { id: "unboxing", name: "开箱体验", description: "从包装到使用完整体验", roles: ["hook", "product", "scenario", "proof", "cta"], hookGuidance: "用开箱或第一视角抓住注意力", voiceoverGuidance: "像真实用户试用，不像广告" },
    { id: "offer-close", name: "利益点收口", description: "集中铺利益点并强 CTA", roles: ["hook", "offer", "proof", "product", "cta"], hookGuidance: "先抛出最值得买的一点", voiceoverGuidance: "利益点要具体，CTA 只留一个" },
];

export function getTemplate(templateId?: string) {
    return builtInVideoFissionTemplates.find((template) => template.id === templateId) || builtInVideoFissionTemplates[0];
}

export function applyTemplateToDesign(design: VideoFissionDesignDoc, templateId: string): VideoFissionDesignDoc {
    const template = getTemplate(templateId);
    return {
        ...structuredClone(design),
        revision: design.revision + 1,
        visualStyle: `${design.visualStyle} · ${template.name}`,
        hook: design.shots[0]?.voiceover || template.hookGuidance,
        voiceoverStyle: template.voiceoverGuidance,
        shots: design.shots.map((shot, index) => ({ ...shot, role: template.roles[index % template.roles.length] })),
    };
}

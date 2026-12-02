import { extractFirstJsonObject } from "@/lib/product-detail/json";
import { normalizeDesignDoc, type PlannedShot } from "@/lib/video-fission/plan";
import { requestImageQuestion, type AiTextMessage } from "@/services/api/image";
import { prepareReferenceImagesForRequest } from "@/services/image-storage";
import type { AiConfig } from "@/stores/use-config-store";
import type { ReferenceImage } from "@/types/image";
import type { VideoFissionAsset, VideoFissionBrief, VideoFissionDesignDoc } from "@/types/video-fission";

function toReferenceImage(asset: VideoFissionAsset): ReferenceImage {
    return {
        id: asset.id,
        name: asset.name,
        type: asset.mimeType,
        dataUrl: asset.url,
        url: asset.url,
        storageKey: asset.storageKey,
        width: asset.width,
        height: asset.height,
        bytes: asset.bytes,
    };
}

function shotSkeleton(plan: PlannedShot[]) {
    return plan.map((shot) => `第${shot.index}镜：${shot.start.toFixed(1)}s 开始，持续 ${shot.duration.toFixed(1)}s`).join("\n");
}

export async function generateVideoFissionDesign(input: {
    config: AiConfig;
    brief: VideoFissionBrief;
    plan: PlannedShot[];
    frames: VideoFissionAsset[];
    productImages: VideoFissionAsset[];
    onDelta?: (text: string) => void;
    signal?: AbortSignal;
}): Promise<VideoFissionDesignDoc> {
    const model = input.config.textModel || input.config.model;
    if (!model) throw new Error("后台创作分组还没有配置文本模型");
    const frameReferences = await prepareReferenceImagesForRequest(input.frames.slice(0, 8).map(toReferenceImage));
    const productReferences = await prepareReferenceImagesForRequest(input.productImages.slice(0, 4).map(toReferenceImage));
    const references = [...frameReferences, ...productReferences].filter((item) => item.dataUrl);
    const prompt = [
        "你是短视频结构复刻策划器。请分析参考片镜头帧、商品图和用户资料，为当前商品设计一条可以直接逐镜生成的新视频。",
        "目标不是照搬原片文案，而是保留原片的镜头顺序、时长节奏、构图作用和情绪推进，替换成当前商品。",
        "必须遵守事实边界：商品名称、功能、参数、成分、价格、认证、效果只能来自用户文字或商品图中明确可见的信息；不确定就写“待确认”，严禁虚构。",
        "商品外观、颜色、包装和 Logo 必须参考商品图；生成提示词里要求画面不出现新增文字、徽标和水印。",
        "屏幕文案短、口语、可直接读；每镜只讲一个信息点。旁白要符合该镜头时长。",
        "输出严格 JSON，不要 Markdown，不要解释。",
        "JSON 结构：",
        '{"title":"","summary":"","hook":"","visualStyle":"","voiceoverStyle":"","shots":[{"index":1,"role":"hook|pain|proof|product|scenario|offer|cta","description":"画面里谁在做什么，具体可见","voiceover":"旁白","onScreenText":"屏幕短文案","prompt":"用于图生视频/参考视频生成的详细提示词","negativePrompt":"负面约束"}]}',
        `镜头骨架（必须逐一对应，不得增减）：\n${shotSkeleton(input.plan)}`,
        `商品资料：${JSON.stringify(input.brief)}`,
        `参考帧图片顺序：前 ${frameReferences.length} 张是原片镜头参考帧，后 ${productReferences.length} 张是当前商品图。`,
    ].join("\n");
    const userContent: AiTextMessage["content"] = references.length
        ? [
            { type: "text", text: prompt },
            ...references.map((item) => ({ type: "image_url" as const, image_url: { url: item.dataUrl } })),
        ]
        : prompt;
    const raw = await requestImageQuestion(
        { ...input.config, model },
        [
            { role: "system", content: "你是严谨的电商短视频导演和分镜策划器，只输出合法 JSON。" },
            { role: "user", content: userContent },
        ],
        input.onDelta || (() => undefined),
        { signal: input.signal },
    );
    const json = extractFirstJsonObject(raw);
    if (!json) throw new Error("文本模型没有返回可解析的设计文档");
    let parsed: unknown;
    try {
        parsed = JSON.parse(json);
    } catch {
        throw new Error("设计文档 JSON 解析失败，请重试");
    }
    return normalizeDesignDoc(parsed, {
        brief: input.brief,
        plan: input.plan,
        frameAssetIds: input.frames.map((frame) => frame.id),
    });
}

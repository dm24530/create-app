import { nanoid } from "nanoid";

import { requestEdit, requestGeneration } from "@/services/api/image";
import { uploadImage } from "@/services/image-storage";
import type { AiConfig } from "@/stores/use-config-store";
import type { ReferenceImage } from "@/types/image";
import type { VideoFissionAsset, VideoFissionProject, VideoFissionShot } from "@/types/video-fission";

function reference(asset: VideoFissionAsset): ReferenceImage {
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

export async function generateVideoFissionKeyframe(input: {
    config: AiConfig;
    project: VideoFissionProject;
    shot: VideoFissionShot;
    signal?: AbortSignal;
}): Promise<VideoFissionAsset> {
    const model = input.project.imageModel || input.config.imageModel || input.config.model;
    if (!model) throw new Error("后台创作分组还没有配置生图模型");
    if (!input.project.productImages.length) throw new Error("请先上传商品图");
    const sourceFrame = input.project.frames.find((asset) => asset.id === input.shot.frameAssetId);
    const references = [...input.project.productImages.slice(0, 4), ...(sourceFrame ? [sourceFrame] : [])].map(reference);
    const prompt = [
        `为短视频第 ${input.shot.index} 镜生成一张起始关键帧。`,
        `画面：${input.shot.description}`,
        `镜头作用：${input.shot.role}`,
        sourceFrame ? "最后一张是原片参考帧，只借鉴构图、机位、光线和节奏，不要照搬其中的商品。" : "",
        "前几张是当前商品图，商品外观、颜色、包装和 Logo 必须严格保持一致。",
        "竖屏 9:16 构图，真实手机拍摄质感，画面中不要出现文字、价格、新增 Logo、水印或 UI。",
        input.shot.prompt,
        `禁止：${input.shot.negativePrompt}`,
    ].filter(Boolean).join("\n");
    const imageConfig: AiConfig = { ...input.config, model, imageModel: model, count: "1", size: "1024x1536" };
    const results = references.length
        ? await requestEdit(imageConfig, prompt, references, { signal: input.signal })
        : await requestGeneration(imageConfig, prompt, { signal: input.signal });
    const first = results.find((image) => Boolean(image.dataUrl));
    if (!first) throw new Error("生图接口没有返回关键帧");
    const uploaded = await uploadImage(first.dataUrl);
    return {
        id: nanoid(),
        kind: "keyframe",
        name: `镜头 ${input.shot.index} 关键帧`,
        mimeType: uploaded.mimeType || "image/png",
        url: uploaded.url,
        storageKey: uploaded.storageKey,
        width: uploaded.width,
        height: uploaded.height,
        bytes: uploaded.bytes,
        createdAt: Date.now(),
    };
}

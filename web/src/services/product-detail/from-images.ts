import { nanoid } from "nanoid";

import { useProductDetailStore } from "@/stores/use-product-detail-store";
import type { ProductCopyBlock, ProductDetailAsset, ProductDetailPlatform, ProductPageRole, Storyboard, StoryboardPage } from "@/types/product-detail";

export type DetailSourceImage = {
    assetId?: string;
    title: string;
    storageKey?: string;
    url?: string;
    mimeType: string;
    width?: number;
    height?: number;
    bytes?: number;
    kind?: "product" | "reference";
};

const ROLE_SEQUENCE: ProductPageRole[] = ["hero", "core-benefit", "feature-detail", "scenario", "specification", "closing"];

export function createProductDetailFromImages(input: {
    projectId?: string;
    name?: string;
    platform?: ProductDetailPlatform;
    images: DetailSourceImage[];
}) {
    if (!input.images.length) throw new Error("请先选择至少一张图片");
    const store = useProductDetailStore.getState();
    let projectId = input.projectId || store.workspace.activeProjectId;
    let project = projectId ? store.workspace.projects.find((item) => item.id === projectId) : undefined;
    if (!project) {
        projectId = store.createProject(input.name || input.images[0]?.title || "图片详情页", input.platform || "tmall");
        store.selectProject(projectId);
        project = useProductDetailStore.getState().workspace.projects.find((item) => item.id === projectId);
    }
    if (!project) throw new Error("创建商品详情项目失败");

    const now = Date.now();
    const nextAssets = [...project.assets];
    const orderedAssets = input.images.slice(0, 12).map((image, index) => {
        const existing = image.assetId ? nextAssets.find((asset) => asset.id === image.assetId) : undefined;
        if (existing) return existing;
        const duplicate = nextAssets.find((asset) => image.storageKey ? asset.storageKey === image.storageKey : Boolean(image.url && asset.url === image.url));
        if (duplicate) return duplicate;
        const asset: ProductDetailAsset = {
            id: `detail-image-${nanoid(10)}`,
            name: image.title || `图片 ${index + 1}`,
            kind: image.kind || "product",
            storageKey: image.storageKey,
            url: image.url,
            mimeType: image.mimeType || "image/png",
            width: image.width,
            height: image.height,
            bytes: image.bytes,
            createdAt: now,
        };
        nextAssets.push(asset);
        return asset;
    });

    const productName = input.name || project.brief.productName || orderedAssets[0]?.name || "商品详情页";
    const patch = {
        productName,
        productAssetIds: Array.from(new Set([...project.brief.productAssetIds, ...orderedAssets.filter((asset) => asset.kind === "product").map((asset) => asset.id)])),
        referenceAssetIds: Array.from(new Set([...project.brief.referenceAssetIds, ...orderedAssets.filter((asset) => asset.kind === "reference").map((asset) => asset.id)])),
    };
    useProductDetailStore.getState().updateProject(project.id, (current) => ({ ...current, name: productName, assets: nextAssets }));
    useProductDetailStore.getState().updateBrief(project.id, patch);
    const updated = useProductDetailStore.getState().workspace.projects.find((item) => item.id === project.id);
    if (!updated) throw new Error("更新商品详情项目失败");
    const storyboard = buildStoryboard(updated, orderedAssets);
    useProductDetailStore.getState().setStoryboard(updated.id, storyboard);
    useProductDetailStore.getState().setProjectStatus(updated.id, "review");
    return { projectId: updated.id, storyboard, assets: orderedAssets };
}

function buildStoryboard(project: ReturnType<typeof useProductDetailStore.getState>["workspace"]["projects"][number], assets: ProductDetailAsset[]): Storyboard {
    const pages = assets.map((asset, index): StoryboardPage => {
        const role = ROLE_SEQUENCE[index] || (index === assets.length - 1 ? "closing" : "scenario");
        const fact = project.brief.sellingPoints.find((item) => item.source !== "unconfirmed")?.text || project.brief.description || "请补充本页核心卖点";
        const copy: ProductCopyBlock[] = index === 0
            ? [
                { id: `copy-${index}-eyebrow`, kind: "eyebrow", text: project.brief.category || "商品详情" },
                { id: `copy-${index}-title`, kind: "title", text: project.brief.productName || asset.name },
                { id: `copy-${index}-body`, kind: "body", text: fact },
            ]
            : [
                { id: `copy-${index}-eyebrow`, kind: "eyebrow", text: roleLabel(role) },
                { id: `copy-${index}-title`, kind: "title", text: asset.name || `${roleLabel(role)} ${index + 1}` },
                { id: `copy-${index}-body`, kind: "body", text: fact },
            ];
        return {
            id: `detail-page-${nanoid(10)}`,
            order: index + 1,
            role,
            title: index === 0 ? project.brief.productName || asset.name : `${roleLabel(role)} ${index + 1}`,
            message: fact,
            copy,
            visualPrompt: `使用已选图片作为第 ${index + 1} 屏背景，保持主体和构图`,
            negativePrompt: [],
            referenceAssetIds: [asset.id],
            factRefs: project.brief.sellingPoints.filter((item) => item.source !== "unconfirmed").map((item) => item.id),
            layoutTemplateId: `detail-${role}`,
            status: "ready",
            generatedAssetId: asset.id,
        };
    });
    return { id: `storyboard-${nanoid(10)}`, revision: (project.storyboard?.revision || 0) + 1, status: "draft", pages, briefRevision: project.brief.revision };
}

function roleLabel(role: ProductPageRole) {
    return ({ hero: "首屏", "pain-point": "痛点", "core-benefit": "核心卖点", "feature-detail": "细节", scenario: "场景", "how-to-use": "使用方式", specification: "规格", trust: "信任", closing: "收尾" } as Record<ProductPageRole, string>)[role];
}

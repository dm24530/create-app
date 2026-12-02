import { nanoid } from "nanoid";

import type { CanvasAgentOp, CanvasAgentSnapshot } from "@/lib/canvas/canvas-agent-ops";
import { getNodeSpec } from "@/lib/canvas/node-registry";
import { useConfigStore } from "@/stores/use-config-store";
import { resolveProductDetailImageModel } from "@/lib/product-detail/models";
import { CanvasNodeType, type CanvasNodeData } from "@/types/canvas";
import type { ProductCopyBlock, ProductDetailAsset, ProductDetailProject, StoryboardPage } from "@/types/product-detail";

export type ProductDetailCanvasSyncResult = {
    project: ProductDetailProject;
    changed: boolean;
};

export type ProductDetailToCanvasPlan = {
    ops: CanvasAgentOp[];
    groupId: string;
    nodeIds: string[];
};

export function syncCanvasToProductDetail(project: ProductDetailProject, snapshot: CanvasAgentSnapshot): ProductDetailCanvasSyncResult {
    const projectNodes = snapshot.nodes.filter((node) => node.metadata?.productDetailProjectId === project.id && node.metadata?.productDetailPageId);
    if (!projectNodes.length) return { project, changed: false };
    const imageNodes = projectNodes.filter((node) => node.type !== CanvasNodeType.Text && Boolean(node.metadata?.productDetailPageRole));
    const copyNodes = projectNodes.filter((node) => node.type === CanvasNodeType.Text);
    if (!project.storyboard || !imageNodes.length) return { project, changed: false };

    const imageByPage = new Map(imageNodes.map((node) => [String(node.metadata?.productDetailPageId), node]));
    const copyByPage = new Map(copyNodes.map((node) => [String(node.metadata?.productDetailPageId), node]));
    const sortedPageIds = [...imageNodes]
        .sort((left, right) => left.position.y - right.position.y || left.position.x - right.position.x)
        .map((node) => String(node.metadata?.productDetailPageId));
    const assets = [...project.assets];
    const pages = project.storyboard.pages.map((page) => {
        const imageNode = imageByPage.get(page.id);
        if (!imageNode) return page;
        const copyNode = copyByPage.get(page.id);
        const copy = copyNode?.metadata?.content !== undefined ? mergeCopyContent(page.copy, copyNode.metadata.content) : imageNode.metadata?.productDetailCopy || page.copy;
        const generated = generatedAssetFromNode(project, page, imageNode, assets);
        if (generated && !assets.some((asset) => asset.id === generated.id)) assets.push(generated);
        const status = imageNodeStatus(imageNode);
        return {
            ...page,
            order: sortedPageIds.indexOf(page.id) >= 0 ? sortedPageIds.indexOf(page.id) + 1 : page.order,
            title: cleanPageTitle(imageNode.title || page.title),
            message: copy.find((item) => item.kind === "body")?.text || copy.find((item) => item.kind === "title")?.text || page.message,
            copy,
            visualPrompt: String(imageNode.metadata?.prompt || imageNode.metadata?.composerContent || page.visualPrompt),
            status,
            generatedAssetId: generated?.id || page.generatedAssetId,
            error: imageNode.metadata?.errorDetails,
        };
    }).sort((left, right) => left.order - right.order).map((page, index) => ({ ...page, order: index + 1 }));
    const next: ProductDetailProject = {
        ...project,
        name: project.brief.productName || project.name,
        assets,
        storyboard: {
            ...project.storyboard,
            revision: project.storyboard.revision + 1,
            status: "draft",
            warning: undefined,
            pages,
        },
        status: "storyboard_draft",
        updatedAt: Date.now(),
    };
    return { project: next, changed: JSON.stringify({ pages: project.storyboard.pages, assets: project.assets }) !== JSON.stringify({ pages: next.storyboard?.pages, assets: next.assets }) };
}

export function buildProductDetailToCanvasOps(project: ProductDetailProject, snapshot: CanvasAgentSnapshot): ProductDetailToCanvasPlan {
    const pages = project.storyboard?.pages || [];
    if (!pages.length) throw new Error("请先生成商品详情分镜");
    const config = useConfigStore.getState().config;
    const imageModel = resolveProductDetailImageModel(project, config);
    const existingGroup = project.canvasGroupId ? snapshot.nodes.find((node) => node.id === project.canvasGroupId && node.type === CanvasNodeType.Group) : undefined;
    const groupId = existingGroup?.id || `product-detail-${project.id}-${nanoid(6)}`;
    const pageNodeIds = pages.map((page) => `product-detail-page-${page.id}`);
    const copyNodeIds = pages.map((page) => `product-detail-copy-${page.id}`);
    const assetMap = new Map(project.assets.map((asset) => [asset.id, asset]));
    const nextX = snapshot.nodes.length ? Math.max(...snapshot.nodes.map((node) => node.position.x + node.width)) + 120 : 0;
    const ops: CanvasAgentOp[] = [];
    pages.forEach((page, index) => {
        const generated = page.generatedAssetId ? assetMap.get(page.generatedAssetId) : undefined;
        const metadata = pageImageMetadata(project, page, generated, imageModel, groupId);
        const pageNode = snapshot.nodes.find((node) => node.id === pageNodeIds[index]);
        if (pageNode) {
            ops.push({ type: "update_node", id: pageNode.id, patch: { title: `${String(index + 1).padStart(2, "0")} ${page.title}` }, metadata });
        } else {
            ops.push({
                type: "add_node",
                id: pageNodeIds[index],
                nodeType: CanvasNodeType.Image,
                title: `${String(index + 1).padStart(2, "0")} ${page.title}`,
                position: { x: nextX, y: index * 656 },
                width: 420,
                height: 560,
                metadata,
            });
        }
        const copyMetadata = pageCopyMetadata(project, page, groupId);
        const copyNode = snapshot.nodes.find((node) => node.id === copyNodeIds[index]);
        if (copyNode) {
            ops.push({ type: "update_node", id: copyNode.id, patch: {}, metadata: copyMetadata });
        } else {
            ops.push({
                type: "add_node",
                id: copyNodeIds[index],
                nodeType: CanvasNodeType.Text,
                title: `文案 ${String(index + 1).padStart(2, "0")}`,
                position: { x: nextX + 448, y: index * 656 },
                width: 280,
                height: 560,
                metadata: copyMetadata,
            });
        }
    });
    const ids = [...pageNodeIds, ...copyNodeIds];
    if (existingGroup) ops.push({ type: "set_group_members", groupId, nodeIds: ids });
    else ops.push({ type: "group_nodes", ids, id: groupId, title: `${project.name} · 商品详情页` });
    return { ops, groupId, nodeIds: ids };
}

function pageImageMetadata(project: ProductDetailProject, page: StoryboardPage, generated: ProductDetailAsset | undefined, imageModel: string, groupId: string) {
    return {
        generationMode: "image" as const,
        generationType: "generation" as const,
        composerContent: page.visualPrompt,
        prompt: page.visualPrompt,
        model: imageModel,
        size: "3:4",
        status: page.status === "failed" ? "error" as const : generated ? "success" as const : page.status === "generating" ? "loading" as const : "idle" as const,
        errorDetails: page.error,
        storageKey: generated?.storageKey,
        content: generated?.url,
        mimeType: generated?.mimeType,
        bytes: generated?.bytes,
        naturalWidth: generated?.width,
        naturalHeight: generated?.height,
        productDetailProjectId: project.id,
        productDetailPageId: page.id,
        productDetailPageRole: page.role,
        productDetailPageOrder: page.order,
        productDetailCopy: page.copy,
        productDetailPlatform: project.platform,
        productDetailCanvasGroupId: groupId,
    };
}

function pageCopyMetadata(project: ProductDetailProject, page: StoryboardPage, groupId: string) {
    return {
        content: page.copy.map((block) => block.text.trim()).filter(Boolean).join("\n"),
        status: "success" as const,
        fontSize: 16,
        productDetailProjectId: project.id,
        productDetailPageId: page.id,
        productDetailPageRole: page.role,
        productDetailPageOrder: page.order,
        productDetailCopy: page.copy,
        productDetailPlatform: project.platform,
        productDetailCanvasGroupId: groupId,
    };
}

function generatedAssetFromNode(project: ProductDetailProject, page: StoryboardPage, node: CanvasNodeData, assets: ProductDetailAsset[]): ProductDetailAsset | null {
    const primaryImage = node.metadata?.primaryImageId ? node.metadata.images?.find((image) => image.id === node.metadata?.primaryImageId) : undefined;
    const storageKey = primaryImage?.storageKey || node.metadata?.storageKey;
    const url = primaryImage?.content || node.metadata?.content;
    if (!storageKey && !url) return null;
    const id = `canvas-generated-${page.id}`;
    const existing = assets.find((asset) => asset.id === id || (storageKey && asset.storageKey === storageKey));
    return {
        id: existing?.id || id,
        name: `${page.title} 底图`,
        kind: "generated",
        storageKey,
        url: url || existing?.url,
        mimeType: primaryImage?.mimeType || node.metadata?.mimeType || existing?.mimeType || "image/png",
        width: primaryImage?.naturalWidth || node.metadata?.naturalWidth || existing?.width,
        height: primaryImage?.naturalHeight || node.metadata?.naturalHeight || existing?.height,
        bytes: primaryImage?.bytes || node.metadata?.bytes || existing?.bytes,
        createdAt: existing?.createdAt || Date.now(),
    };
}

function imageNodeStatus(node: CanvasNodeData): StoryboardPage["status"] {
    if (node.metadata?.status === "success" && (node.metadata?.storageKey || node.metadata?.content)) return "ready";
    if (node.metadata?.status === "loading") return "generating";
    if (node.metadata?.status === "error") return "failed";
    return "draft";
}

function mergeCopyContent(blocks: ProductCopyBlock[], content: string): ProductCopyBlock[] {
    const lines = String(content || "").split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    if (!lines.length) return blocks;
    const next = blocks.map((block, index) => ({ ...block, text: index < lines.length ? lines[index] : block.text }));
    if (lines.length > blocks.length && next.length) next[next.length - 1] = { ...next[next.length - 1], text: lines.slice(blocks.length - 1).join("\n") };
    return next;
}

function cleanPageTitle(value: string) {
    return value.replace(/^\d+\s+/, "").trim();
}

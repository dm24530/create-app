import { describe, expect, it } from "vitest";

import { buildProductDetailToCanvasOps, syncCanvasToProductDetail } from "@/lib/product-detail/canvas-sync";
import { createEmptyBrief } from "@/lib/product-detail/defaults";
import { applyCanvasAgentOps, type CanvasAgentSnapshot } from "@/lib/canvas/canvas-agent-ops";
import type { ProductDetailProject, StoryboardPage } from "@/types/product-detail";

function page(id: string, order: number): StoryboardPage {
    return {
        id,
        order,
        role: order === 1 ? "hero" : "core-benefit",
        title: `页面 ${order}`,
        message: `说明 ${order}`,
        copy: [
            { id: `${id}-title`, kind: "title", text: `标题 ${order}` },
            { id: `${id}-body`, kind: "body", text: `正文 ${order}` },
        ],
        visualPrompt: `提示词 ${order}`,
        negativePrompt: [],
        referenceAssetIds: [],
        factRefs: [],
        layoutTemplateId: `detail-${order}`,
        status: "ready",
        generatedAssetId: `asset-${id}`,
    };
}

function project(): ProductDetailProject {
    const now = Date.now();
    return {
        id: "project-1",
        userId: 1,
        name: "测试商品",
        status: "review",
        platform: "tmall",
        brief: { ...createEmptyBrief("tmall"), productName: "测试商品" },
        skillIds: [],
        conversationId: "conversation-1",
        messages: [],
        storyboard: { id: "storyboard-1", revision: 1, status: "confirmed", pages: [page("page-1", 1), page("page-2", 2)] },
        pageSpecs: [],
        assets: [
            { id: "asset-page-1", name: "图 1", kind: "generated", storageKey: "image:1", mimeType: "image/png", createdAt: now },
            { id: "asset-page-2", name: "图 2", kind: "generated", storageKey: "image:2", mimeType: "image/png", createdAt: now },
        ],
        createdAt: now,
        updatedAt: now,
        canvasGroupId: "g-1",
    };
}

const empty: CanvasAgentSnapshot = { projectId: "canvas-1", title: "Canvas", nodes: [], connections: [], selectedNodeIds: [], viewport: { x: 0, y: 0, k: 1 } };

describe("product detail canvas sync", () => {
    it("writes canvas title, copy, prompt, order and generated asset back to the project", () => {
        const p = project();
        const source: CanvasAgentSnapshot = {
            ...empty,
            nodes: [
                { id: "product-detail-page-page-2", type: "image", title: "01 页面 2", position: { x: 0, y: 0 }, width: 420, height: 560, metadata: { productDetailProjectId: p.id, productDetailPageId: "page-2", productDetailPageRole: "core-benefit", prompt: "新提示词 2", status: "success", storageKey: "image:new-2", mimeType: "image/png", naturalWidth: 750, naturalHeight: 1000 } },
                { id: "product-detail-page-page-1", type: "image", title: "02 页面 1", position: { x: 0, y: 700 }, width: 420, height: 560, metadata: { productDetailProjectId: p.id, productDetailPageId: "page-1", productDetailPageRole: "hero", prompt: "新提示词 1", status: "success", storageKey: "image:new-1", mimeType: "image/png" } },
                { id: "product-detail-copy-page-1", type: "text", title: "文案 1", position: { x: 500, y: 700 }, width: 280, height: 560, metadata: { productDetailProjectId: p.id, productDetailPageId: "page-1", content: "新标题\n新正文", status: "success" } },
            ],
        };
        const result = syncCanvasToProductDetail(p, source);
        expect(result.changed).toBe(true);
        const pages = result.project.storyboard?.pages || [];
        expect(pages.map((item) => item.id)).toEqual(["page-2", "page-1"]);
        expect(pages[1].title).toBe("页面 1");
        expect(pages[1].visualPrompt).toBe("新提示词 1");
        expect(pages[1].copy.map((item) => item.text)).toEqual(["新标题", "新正文"]);
        expect(pages[1].generatedAssetId).toMatch(/^canvas-generated-/);
        expect(result.project.assets.some((asset) => asset.storageKey === "image:new-1")).toBe(true);
    });

    it("updates existing canvas nodes in place when syncing from the workbench", () => {
        const p = project();
        const snapshot: CanvasAgentSnapshot = {
            ...empty,
            nodes: [
                { id: "product-detail-page-page-1", type: "image", title: "旧标题", position: { x: 123, y: 456 }, width: 420, height: 560, metadata: { productDetailProjectId: p.id, productDetailPageId: "page-1" } },
                { id: "g-1", type: "group", title: "详情页", position: { x: 0, y: 0 }, width: 800, height: 700, metadata: {} },
            ],
        };
        const plan = buildProductDetailToCanvasOps(p, snapshot);
        expect(plan.ops.some((op) => op.type === "update_node" && op.id === "product-detail-page-page-1")).toBe(true);
        expect(plan.ops.some((op) => op.type === "add_node" && op.id === "product-detail-copy-page-1")).toBe(true);
        const after = applyCanvasAgentOps(snapshot, plan.ops);
        expect(after.nodes.find((node) => node.id === "product-detail-page-page-1")?.position).toEqual({ x: 123, y: 456 });
        expect(after.nodes.find((node) => node.id === "product-detail-page-page-1")?.metadata?.prompt).toBe("提示词 1");
        expect(after.nodes.find((node) => node.id === "product-detail-copy-page-1")?.metadata?.content).toBe("标题 1\n正文 1");
    });
});

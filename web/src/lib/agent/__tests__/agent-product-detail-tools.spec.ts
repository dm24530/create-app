import { beforeEach, describe, expect, it, vi } from "vitest";

import { buildProductDetailCanvasPlan, runProductDetailTool } from "@/lib/agent/agent-product-detail-tools";
import { applyCanvasAgentOps, type CanvasAgentSnapshot } from "@/lib/canvas/canvas-agent-ops";
import { createEmptyBrief, createEmptyWorkspace } from "@/lib/product-detail/defaults";
import { useProductDetailStore } from "@/stores/use-product-detail-store";
import type { ProductDetailProject, StoryboardPage } from "@/types/product-detail";

function page(id: string, order: number, generatedAssetId?: string): StoryboardPage {
    return {
        id,
        order,
        role: order === 0 ? "hero" : "core-benefit",
        title: `页面 ${order + 1}`,
        message: "页面说明",
        copy: [{ id: `${id}-title`, kind: "title", text: `标题 ${order + 1}` }],
        visualPrompt: `商品详情页第 ${order + 1} 屏`,
        negativePrompt: [],
        referenceAssetIds: [],
        factRefs: [],
        layoutTemplateId: "detail-hero",
        status: generatedAssetId ? "ready" : "draft",
        generatedAssetId,
    };
}

function project(): ProductDetailProject {
    const now = Date.now();
    return {
        id: "project-1",
        userId: 1,
        name: "测试商品",
        status: "storyboard_confirmed",
        platform: "tmall",
        brief: { ...createEmptyBrief("tmall"), productName: "测试商品", category: "家居" },
        skillIds: [],
        conversationId: "conversation-1",
        messages: [],
        storyboard: {
            id: "storyboard-1",
            revision: 1,
            status: "confirmed",
            pages: [page("page-1", 0, "asset-1"), page("page-2", 1)],
        },
        pageSpecs: [],
        assets: [{ id: "asset-1", name: "已生成底图", kind: "generated", storageKey: "image:asset-1", mimeType: "image/png", width: 750, height: 1000, bytes: 1000, createdAt: now }],
        createdAt: now,
        updatedAt: now,
    };
}

const emptySnapshot: CanvasAgentSnapshot = { projectId: "canvas-1", title: "Canvas", nodes: [], connections: [], selectedNodeIds: [], viewport: { x: 0, y: 0, k: 1 } };

vi.mock("@/services/product-detail/storage", () => ({
    loadProductDetailWorkspace: vi.fn(async () => createEmptyWorkspace()),
    saveProductDetailWorkspace: vi.fn(async () => undefined),
    clearProductDetailWorkspace: vi.fn(async () => undefined),
}));

describe("product detail canvas plan", () => {
    it("maps storyboard pages into an ordered detail-page group", () => {
        const plan = buildProductDetailCanvasPlan(project(), emptySnapshot, { x: 100, y: 200, imageModel: "model-a", autoRun: true });
        expect(plan.pageNodeIds).toEqual(["product-detail-page-page-1", "product-detail-page-page-2"]);
        expect(plan.groupId).toMatch(/^product-detail-project-1-/);
        const addOps = plan.ops.filter((op) => op.type === "add_node");
        expect(addOps).toHaveLength(4);
        expect(addOps[0]).toMatchObject({
            type: "add_node",
            title: "01 页面 1",
            position: { x: 100, y: 200 },
            metadata: {
                productDetailProjectId: "project-1",
                productDetailPageId: "page-1",
                productDetailPageOrder: 0,
                productDetailCanvasGroupId: plan.groupId,
                model: "model-a",
            },
        });
        expect(addOps[1]).toMatchObject({ position: { x: 100, y: 856 }, metadata: { productDetailPageId: "page-2" } });
        expect(plan.ops.find((op) => op.type === "group_nodes")).toMatchObject({ id: plan.groupId, ids: [...plan.pageNodeIds, ...plan.copyNodeIds] });
        expect(plan.ops.filter((op) => op.type === "run_generation")).toEqual([{ type: "run_generation", nodeId: "product-detail-page-page-2", mode: "image", prompt: "商品详情页第 2 屏" }]);
    });

    it("applies the plan as one valid canvas transaction", () => {
        const plan = buildProductDetailCanvasPlan(project(), emptySnapshot, {});
        const result = applyCanvasAgentOps(emptySnapshot, plan.ops.filter((op) => op.type !== "run_generation"));
        expect(result.nodes.find((node) => node.id === plan.groupId)?.type).toBe("group");
        expect(result.nodes.filter((node) => node.metadata?.productDetailProjectId === "project-1")).toHaveLength(4);
    });

    it("replaces previously applied detail nodes when requested", () => {
        const firstPlan = buildProductDetailCanvasPlan(project(), emptySnapshot, {});
        const first = applyCanvasAgentOps(emptySnapshot, firstPlan.ops.filter((op) => op.type !== "run_generation"));
        const withLink = { ...project(), canvasProjectId: first.projectId, canvasGroupId: firstPlan.groupId };
        const secondPlan = buildProductDetailCanvasPlan(withLink, first, { replaceExisting: true });
        expect(secondPlan.replaceIds).toHaveLength(5);
        const second = applyCanvasAgentOps(first, secondPlan.ops.filter((op) => op.type !== "run_generation"));
        expect(second.nodes.filter((node) => node.metadata?.productDetailProjectId === "project-1")).toHaveLength(4);
    });
    it("generates detail pages from canvas selection in visual order without navigation", async () => {
        useProductDetailStore.setState({ workspace: createEmptyWorkspace(), loading: false, saving: false, error: "" });
        const snapshot: CanvasAgentSnapshot = {
            projectId: "canvas-1",
            title: "Canvas",
            nodes: [
                { id: "image-3", type: "image", title: "第三张", position: { x: 0, y: 900 }, width: 200, height: 200, metadata: { storageKey: "image:3", mimeType: "image/png" } },
                { id: "image-1", type: "image", title: "第一张", position: { x: 0, y: 100 }, width: 200, height: 200, metadata: { storageKey: "image:1", mimeType: "image/png" } },
                { id: "image-2", type: "image", title: "第二张", position: { x: 0, y: 500 }, width: 200, height: 200, metadata: { storageKey: "image:2", mimeType: "image/png" } },
            ],
            connections: [],
            selectedNodeIds: ["image-3", "image-1", "image-2"],
            viewport: { x: 0, y: 0, k: 1 },
        };
        const execution = await runProductDetailTool("product_detail_generate_from_images", {}, {
            canvasSnapshot: snapshot,
            applyOps: (ops) => applyCanvasAgentOps(snapshot, ops),
        });
        expect(execution.result).toMatchObject({ ok: true, source: "canvas", pageCount: 3 });
        expect((execution.result as { images: Array<{ name: string }> }).images.map((item) => item.name)).toEqual(["第一张", "第二张", "第三张"]);
        const project = useProductDetailStore.getState().workspace.projects[0];
        expect(project.storyboard?.pages.map((page) => page.order)).toEqual([1, 2, 3]);
    });
});

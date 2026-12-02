import { buildProductDetailCanvasPlan } from "@/lib/agent/agent-product-detail-tools";
import { applyCanvasAgentOps, type CanvasAgentSnapshot } from "@/lib/canvas/canvas-agent-ops";
import { buildProductDetailToCanvasOps } from "@/lib/product-detail/canvas-sync";
import { useCanvasStore } from "@/stores/canvas/use-canvas-store";
import type { ProductDetailProject } from "@/types/product-detail";

export type ProductDetailCanvasOpenResult = {
    canvasProjectId: string;
    groupId?: string;
    nodeIds: string[];
    applied: boolean;
};

export function openProductDetailProjectOnCanvas(project: ProductDetailProject, options: { replaceExisting?: boolean } = {}): ProductDetailCanvasOpenResult {
    if (!project.storyboard?.pages.length) throw new Error("请先生成商品详情分镜");
    const store = useCanvasStore.getState();
    let canvas = project.canvasProjectId ? store.projects.find((item) => item.id === project.canvasProjectId) : undefined;
    if (!canvas) {
        const id = store.createProject(`${project.name} · 商品详情页`);
        canvas = useCanvasStore.getState().projects.find((item) => item.id === id);
    }
    if (!canvas) throw new Error("创建商品详情画布失败");
    const current = canvas;
    const snapshot: CanvasAgentSnapshot = {
        projectId: current.id,
        title: current.title,
        nodes: current.nodes,
        connections: current.connections,
        selectedNodeIds: [],
        viewport: current.viewport,
    };
    const existingGroup = project.canvasGroupId && current.nodes.some((node) => node.id === project.canvasGroupId && node.type === "group");
    if (existingGroup && options.replaceExisting !== true) {
        const sync = buildProductDetailToCanvasOps(project, snapshot);
        const after = applyCanvasAgentOps(snapshot, sync.ops);
        useCanvasStore.getState().updateProject(current.id, { nodes: after.nodes, connections: after.connections, viewport: after.viewport });
        return { canvasProjectId: current.id, groupId: sync.groupId, nodeIds: sync.nodeIds, applied: true };
    }
    const plan = buildProductDetailCanvasPlan(project, snapshot, { replaceExisting: options.replaceExisting === true });
    const after = applyCanvasAgentOps(snapshot, plan.ops.filter((op) => op.type !== "run_generation"));
    useCanvasStore.getState().updateProject(current.id, { nodes: after.nodes, connections: after.connections, viewport: after.viewport });
    return { canvasProjectId: current.id, groupId: plan.groupId, nodeIds: [...plan.pageNodeIds, ...plan.copyNodeIds], applied: true };
}

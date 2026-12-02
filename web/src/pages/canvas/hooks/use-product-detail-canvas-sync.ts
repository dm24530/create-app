import { useEffect, useRef } from "react";

import { syncCanvasToProductDetail } from "@/lib/product-detail/canvas-sync";
import { useProductDetailStore } from "@/stores/use-product-detail-store";
import type { CanvasConnection, CanvasNodeData, ViewportTransform } from "@/types/canvas";

const SYNC_DELAY_MS = 350;

export function useProductDetailCanvasSync(input: { projectId: string; title: string; nodes: CanvasNodeData[]; connections: CanvasConnection[]; viewport: ViewportTransform }) {
    const syncingRef = useRef(false);
    useEffect(() => {
        const projectIds = Array.from(new Set(input.nodes.map((node) => node.metadata?.productDetailProjectId).filter((id): id is string => Boolean(id))));
        if (!projectIds.length || syncingRef.current) return;
        const timer = window.setTimeout(() => {
            if (syncingRef.current) return;
            syncingRef.current = true;
            try {
                const store = useProductDetailStore.getState();
                for (const projectId of projectIds) {
                    const project = store.workspace.projects.find((item) => item.id === projectId);
                    if (!project) continue;
                    const result = syncCanvasToProductDetail(project, {
                        projectId: input.projectId,
                        title: input.title,
                        nodes: input.nodes,
                        connections: input.connections,
                        selectedNodeIds: [],
                        viewport: input.viewport,
                    });
                    if (result.changed) useProductDetailStore.getState().updateProject(projectId, () => result.project);
                }
            } finally {
                syncingRef.current = false;
            }
        }, SYNC_DELAY_MS);
        return () => window.clearTimeout(timer);
    }, [input.connections, input.nodes, input.projectId, input.title, input.viewport]);
}

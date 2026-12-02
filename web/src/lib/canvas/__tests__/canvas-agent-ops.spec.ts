import { describe, expect, it } from "vitest";

import { applyCanvasAgentOps, summarizeCanvasAgentChanges, type CanvasAgentSnapshot } from "@/lib/canvas/canvas-agent-ops";
import { CanvasNodeType, type CanvasNodeData } from "@/types/canvas";

function node(id: string, type: CanvasNodeType = CanvasNodeType.Text, patch: Partial<CanvasNodeData> = {}): CanvasNodeData {
    return { id, type, title: id, position: { x: 0, y: 0 }, width: 200, height: 120, metadata: { content: id }, ...patch };
}

function snapshot(nodes: CanvasNodeData[] = []): CanvasAgentSnapshot {
    return { projectId: "project-1", title: "Test", nodes, connections: [], selectedNodeIds: [], viewport: { x: 0, y: 0, k: 1 } };
}

describe("canvas agent operations", () => {
    it("adds nodes and creates connections as one transaction", () => {
        const result = applyCanvasAgentOps(snapshot(), [
            { type: "add_node", id: "text-1", nodeType: CanvasNodeType.Text, title: "A", metadata: { content: "A" } },
            { type: "add_node", id: "text-2", nodeType: CanvasNodeType.Text, title: "B" },
            { type: "connect_nodes", id: "edge-1", fromNodeId: "text-1", toNodeId: "text-2" },
        ]);
        expect(result.nodes.map((item) => item.id)).toEqual(["text-1", "text-2"]);
        expect(result.connections).toEqual([{ id: "edge-1", fromNodeId: "text-1", toNodeId: "text-2" }]);
        expect(result.selectedNodeIds).toEqual(["text-2"]);
    });

    it("rejects duplicate ids and batches instead of partially applying", () => {
        const initial = snapshot([node("existing")]);
        expect(() => applyCanvasAgentOps(initial, [
            { type: "add_node", id: "valid", nodeType: CanvasNodeType.Text },
            { type: "add_node", id: "existing", nodeType: CanvasNodeType.Text },
        ])).toThrow("节点 ID 已存在");
        expect(initial.nodes).toHaveLength(1);
    });

    it("moves a group and its members together", () => {
        const group = node("group-1", CanvasNodeType.Group, { position: { x: 0, y: 0 }, width: 600, height: 400 });
        const first = node("a", CanvasNodeType.Text, { position: { x: 20, y: 20 }, metadata: { groupId: "group-1" } });
        const second = node("b", CanvasNodeType.Text, { position: { x: 240, y: 20 }, metadata: { groupId: "group-1" } });
        const result = applyCanvasAgentOps(snapshot([group, first, second]), [
            { type: "move_nodes", items: [{ id: "group-1", dx: 100, dy: 50 }] },
        ]);
        expect(result.nodes.find((item) => item.id === "group-1")?.position).toEqual({ x: 100, y: 50 });
        expect(result.nodes.find((item) => item.id === "a")?.position).toEqual({ x: 120, y: 70 });
        expect(result.nodes.find((item) => item.id === "b")?.position).toEqual({ x: 340, y: 70 });
    });

    it("creates real groups and supports member replacement and ungrouping", () => {
        const grouped = applyCanvasAgentOps(snapshot([node("a"), node("b"), node("c")]), [
            { type: "group_nodes", ids: ["a", "b"], id: "g", title: "详情页" },
        ]);
        expect(grouped.nodes.find((item) => item.id === "g")?.type).toBe(CanvasNodeType.Group);
        expect(grouped.nodes.filter((item) => item.metadata?.groupId === "g").map((item) => item.id)).toEqual(["a", "b"]);

        const replaced = applyCanvasAgentOps(grouped, [
            { type: "set_group_members", groupId: "g", nodeIds: ["b", "c"] },
        ]);
        expect(replaced.nodes.find((item) => item.id === "a")?.metadata?.groupId).toBeUndefined();
        expect(replaced.nodes.find((item) => item.id === "b")?.metadata?.groupId).toBe("g");
        expect(replaced.nodes.find((item) => item.id === "c")?.metadata?.groupId).toBe("g");

        const ungrouped = applyCanvasAgentOps(replaced, [
            { type: "ungroup_nodes", ids: ["g"] },
        ]);
        expect(ungrouped.nodes.some((item) => item.id === "g")).toBe(false);
        expect(ungrouped.nodes.filter((item) => item.metadata?.groupId === "g")).toHaveLength(0);
    });

    it("summarizes only changed canvas data", () => {
        const before = snapshot([node("a")]);
        const after = applyCanvasAgentOps(before, [
            { type: "update_node", id: "a", patch: { title: "updated" } },
            { type: "add_node", id: "b", nodeType: CanvasNodeType.Text },
            { type: "run_generation", nodeId: "b", mode: "image", prompt: "generate" },
        ]);
        expect(summarizeCanvasAgentChanges(before, after, [
            { type: "run_generation", nodeId: "b", mode: "image", prompt: "generate" },
        ])).toMatchObject({
            createdNodeIds: ["b"],
            updatedNodeIds: ["a"],
            submittedNodeIds: ["b"],
            nodeCount: 2,
        });
    });
});

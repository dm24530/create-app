import { nanoid } from "nanoid";

import i18n from "@/i18n";
import { applyGroupSelection, applyUngroupSelection, getGroupWrapRect } from "@/lib/canvas/canvas-node-geometry";
import { getNodeSpec, isBuiltinNodeType, isRegisteredNodeType } from "@/lib/canvas/node-registry";
import { CanvasNodeType, type CanvasConnection, type CanvasNodeData, type CanvasNodeMetadata, type CanvasNodeTypeId, type ViewportTransform } from "@/types/canvas";

export type CanvasAgentOp =
    | { type: "add_node"; id?: string; nodeType?: CanvasNodeTypeId; title?: string; position?: { x: number; y: number }; x?: number; y?: number; width?: number; height?: number; metadata?: CanvasNodeMetadata }
    | { type: "update_node"; id: string; patch?: Partial<CanvasNodeData>; metadata?: CanvasNodeMetadata }
    | { type: "move_nodes"; items: Array<{ id: string; x?: number; y?: number; dx?: number; dy?: number }> }
    | { type: "group_nodes"; ids: string[]; id?: string; title?: string }
    | { type: "ungroup_nodes"; ids: string[] }
    | { type: "set_group_members"; groupId: string; nodeIds: string[] }
    | { type: "delete_node"; id?: string; ids?: string[]; nodeType?: CanvasNodeTypeId }
    | { type: "delete_connections"; id?: string; ids?: string[]; all?: boolean }
    | { type: "connect_nodes"; id?: string; fromNodeId: string; toNodeId: string }
    | { type: "set_viewport"; viewport: ViewportTransform }
    | { type: "select_nodes"; ids: string[] }
    | { type: "run_generation"; nodeId: string; mode?: "text" | "image" | "video" | "audio"; prompt?: string };

export type CanvasAgentSnapshot = {
    projectId: string;
    title: string;
    nodes: CanvasNodeData[];
    connections: CanvasConnection[];
    selectedNodeIds: string[];
    viewport: ViewportTransform;
};

export type CanvasAgentChangeSummary = {
    createdNodeIds: string[];
    updatedNodeIds: string[];
    deletedNodeIds: string[];
    addedConnectionIds: string[];
    deletedConnectionIds: string[];
    submittedNodeIds: string[];
    selectedNodeIds: string[];
    nodeCount: number;
    connectionCount: number;
};

const MAX_AGENT_OPS = 200;
const MAX_CANVAS_NODES = 80;

export function summarizeCanvasAgentOps(ops?: CanvasAgentOp[]) {
    const counts = (Array.isArray(ops) ? ops : []).reduce<Record<string, number>>((acc, op) => {
        if (!op?.type) return acc;
        acc[op.type] = (acc[op.type] || 0) + 1;
        return acc;
    }, {});
    return Object.entries(counts)
        .map(([type, count]) => `${opLabel(type)} ${count}`)
        .join("，");
}

export function summarizeCanvasAgentChanges(before: CanvasAgentSnapshot, after: CanvasAgentSnapshot, ops?: CanvasAgentOp[]): CanvasAgentChangeSummary {
    const beforeNodes = new Map(before.nodes.map((node) => [node.id, node]));
    const afterNodeIds = new Set(after.nodes.map((node) => node.id));
    const beforeConnectionIds = new Set(before.connections.map((connection) => connection.id));
    const afterConnectionIds = new Set(after.connections.map((connection) => connection.id));
    return {
        createdNodeIds: after.nodes.filter((node) => !beforeNodes.has(node.id)).map((node) => node.id),
        updatedNodeIds: after.nodes.filter((node) => beforeNodes.has(node.id) && beforeNodes.get(node.id) !== node).map((node) => node.id),
        deletedNodeIds: before.nodes.filter((node) => !afterNodeIds.has(node.id)).map((node) => node.id),
        addedConnectionIds: after.connections.filter((connection) => !beforeConnectionIds.has(connection.id)).map((connection) => connection.id),
        deletedConnectionIds: before.connections.filter((connection) => !afterConnectionIds.has(connection.id)).map((connection) => connection.id),
        submittedNodeIds: (Array.isArray(ops) ? ops : []).filter((op): op is Extract<CanvasAgentOp, { type: "run_generation" }> => op?.type === "run_generation").map((op) => op.nodeId),
        selectedNodeIds: [...after.selectedNodeIds],
        nodeCount: after.nodes.length,
        connectionCount: after.connections.length,
    };
}

export function applyCanvasAgentOps(snapshot: CanvasAgentSnapshot, ops?: CanvasAgentOp[]) {
    const safeOps = Array.isArray(ops) ? ops.filter((op) => op?.type) : [];
    if (safeOps.length > MAX_AGENT_OPS) throw new Error(`单次 Agent 操作不能超过 ${MAX_AGENT_OPS} 个`);
    let nodes = snapshot.nodes;
    let connections = snapshot.connections;
    let selectedNodeIds = snapshot.selectedNodeIds;
    let viewport = snapshot.viewport;

    safeOps.forEach((op, index) => {
        validateCanvasAgentOp(nodes, op);
        if (op.type === "add_node") {
            if (nodes.length >= MAX_CANVAS_NODES) throw new Error(`画布最多容纳 ${MAX_CANVAS_NODES} 个节点`);
            const nodeType = op.nodeType || CanvasNodeType.Text;
            if (!isBuiltinNodeType(nodeType) && !isRegisteredNodeType(nodeType)) throw new Error(`未注册的节点类型：${nodeType}`);
            const spec = getNodeSpec(nodeType);
            const id = op.id || `${nodeType}-${Date.now()}-${index}`;
            if (nodes.some((node) => node.id === id)) throw new Error(`节点 ID 已存在：${id}`);
            const node: CanvasNodeData = {
                id,
                type: nodeType,
                title: op.title || spec.title,
                position: validPosition(op.position) || { x: finiteNumber(op.x, index * 36), y: finiteNumber(op.y, index * 36) },
                width: positiveNumber(op.width, spec.width),
                height: positiveNumber(op.height, spec.height),
                metadata: { ...spec.metadata, ...op.metadata },
            };
            nodes = [...nodes, node];
            selectedNodeIds = [node.id];
        }
        if (op.type === "update_node") {
            nodes = nodes.map((node) => (node.id === op.id ? {
                ...node,
                ...op.patch,
                id: node.id,
                position: op.patch?.position ? validPosition(op.patch.position) || node.position : node.position,
                metadata: { ...node.metadata, ...op.patch?.metadata, ...op.metadata },
            } : node));
        }
        if (op.type === "move_nodes") {
            nodes = moveNodes(nodes, op.items);
        }
        if (op.type === "group_nodes") {
            const ids = new Set(op.ids);
            const members = nodes.filter((node) => ids.has(node.id) && node.type !== CanvasNodeType.Group);
            if (members.length !== ids.size || members.length < 2) throw new Error("分组至少需要两个有效节点");
            const rect = getGroupWrapRect(members);
            const groupId = op.id || `group-${nanoid()}`;
            if (nodes.some((node) => node.id === groupId)) throw new Error(`分组 ID 已存在：${groupId}`);
            const spec = getNodeSpec(CanvasNodeType.Group);
            const group: CanvasNodeData = {
                id: groupId,
                type: CanvasNodeType.Group,
                title: op.title || spec.title,
                position: { x: rect.x, y: rect.y },
                width: rect.width,
                height: rect.height,
                metadata: { ...spec.metadata },
            };
            const grouped = applyGroupSelection(ids, nodes, connections, group);
            if (!grouped) throw new Error("无法创建画布分组");
            nodes = grouped.nodes;
            connections = grouped.connections;
            selectedNodeIds = grouped.selectedIds;
        }
        if (op.type === "ungroup_nodes") {
            const ids = new Set(op.ids);
            const ungrouped = applyUngroupSelection(ids, nodes, connections);
            if (!ungrouped) throw new Error("没有可解组的节点");
            nodes = ungrouped.nodes;
            connections = ungrouped.connections;
            selectedNodeIds = ungrouped.selectedIds;
        }
        if (op.type === "set_group_members") {
            const result = setGroupMembers(nodes, connections, op.groupId, op.nodeIds);
            nodes = result.nodes;
            connections = result.connections;
        }
        if (op.type === "delete_node") {
            const ids = new Set(op.ids || (op.id ? [op.id] : []));
            nodes = nodes.filter((node) => !ids.has(node.id));
            connections = connections.filter((conn) => !ids.has(conn.fromNodeId) && !ids.has(conn.toNodeId));
            selectedNodeIds = selectedNodeIds.filter((id) => !ids.has(id));
        }
        if (op.type === "delete_connections") {
            const ids = new Set(op.ids || (op.id ? [op.id] : []));
            connections = op.all ? [] : connections.filter((conn) => !ids.has(conn.id));
        }
        if (op.type === "connect_nodes") {
            const exists = connections.some((conn) => conn.fromNodeId === op.fromNodeId && conn.toNodeId === op.toNodeId);
            if (!exists) connections = [...connections, { id: op.id || nanoid(), fromNodeId: op.fromNodeId, toNodeId: op.toNodeId }];
        }
        if (op.type === "set_viewport" && op.viewport) viewport = op.viewport;
        if (op.type === "select_nodes") selectedNodeIds = op.ids.filter((id) => nodes.some((node) => node.id === id));
    });

    return { ...snapshot, nodes, connections, selectedNodeIds, viewport };
}

function validateCanvasAgentOp(nodes: CanvasNodeData[], op: CanvasAgentOp) {
    if (op.type === "add_node") {
        if (op.position && !validPosition(op.position)) throw new Error("add_node.position 无效");
        if (op.x != null && !Number.isFinite(op.x)) throw new Error("add_node.x 无效");
        if (op.y != null && !Number.isFinite(op.y)) throw new Error("add_node.y 无效");
        if (op.width != null && !positiveNumber(op.width, 0)) throw new Error("add_node.width 无效");
        if (op.height != null && !positiveNumber(op.height, 0)) throw new Error("add_node.height 无效");
    }
    if (op.type === "update_node" && !nodes.some((node) => node.id === op.id)) throw new Error(`节点不存在：${op.id}`);
    if (op.type === "move_nodes") {
        if (!op.items.length) throw new Error("move_nodes.items 不能为空");
        const seen = new Set<string>();
        for (const item of op.items) {
            if (!item.id || !nodes.some((node) => node.id === item.id)) throw new Error(`待移动节点不存在：${item.id}`);
            if (seen.has(item.id)) throw new Error(`move_nodes 重复节点：${item.id}`);
            seen.add(item.id);
            for (const value of [item.x, item.y, item.dx, item.dy]) if (value != null && !Number.isFinite(value)) throw new Error("move_nodes 坐标无效");
        }
    }
    if (op.type === "group_nodes" && (!op.ids.length || new Set(op.ids).size !== op.ids.length)) throw new Error("group_nodes.ids 无效");
    if (op.type === "ungroup_nodes" && !op.ids.length) throw new Error("ungroup_nodes.ids 不能为空");
    if (op.type === "set_group_members") {
        const group = nodes.find((node) => node.id === op.groupId && node.type === CanvasNodeType.Group);
        if (!group) throw new Error(`分组不存在：${op.groupId}`);
        const members = new Set(op.nodeIds);
        if (members.size !== op.nodeIds.length) throw new Error("set_group_members.nodeIds 重复");
        if (nodes.some((node) => members.has(node.id) && node.type === CanvasNodeType.Group)) throw new Error("分组不能嵌套分组");
        if (nodes.filter((node) => members.has(node.id)).length !== members.size) throw new Error("set_group_members 包含不存在的节点");
    }
    if (op.type === "delete_node") {
        const ids = op.ids || (op.id ? [op.id] : []);
        if (!ids.length) throw new Error("delete_node 必须指定 id 或 ids");
        if (ids.some((id) => !nodes.some((node) => node.id === id))) throw new Error("delete_node 包含不存在的节点");
    }
    if (op.type === "delete_connections") {
        const ids = op.ids || (op.id ? [op.id] : []);
        if (!op.all && !ids.length) throw new Error("delete_connections 必须指定 id、ids 或 all");
    }
    if (op.type === "connect_nodes") {
        if (!nodes.some((node) => node.id === op.fromNodeId)) throw new Error(`连线源节点不存在：${op.fromNodeId}`);
        const target = nodes.find((node) => node.id === op.toNodeId);
        if (!target) throw new Error(`连线目标节点不存在：${op.toNodeId}`);
        if (target.type === CanvasNodeType.Group) throw new Error("分组不能作为连线目标");
        if (op.fromNodeId === op.toNodeId) throw new Error("不能连接同一个节点");
    }
    if (op.type === "select_nodes" && op.ids.some((id) => !nodes.some((node) => node.id === id))) throw new Error("select_nodes 包含不存在的节点");
    if (op.type === "run_generation" && !nodes.some((node) => node.id === op.nodeId)) throw new Error(`生成节点不存在：${op.nodeId}`);
}

function moveNodes(nodes: CanvasNodeData[], items: Extract<CanvasAgentOp, { type: "move_nodes" }>["items"]) {
    const itemById = new Map(items.map((item) => [item.id, item]));
    const groupDeltas = new Map<string, { dx: number; dy: number }>();
    for (const item of items) {
        const node = nodes.find((candidate) => candidate.id === item.id);
        if (!node || node.type !== CanvasNodeType.Group) continue;
        groupDeltas.set(node.id, {
            dx: item.dx ?? (item.x != null ? item.x - node.position.x : 0),
            dy: item.dy ?? (item.y != null ? item.y - node.position.y : 0),
        });
    }
    return nodes.map((node) => {
        const item = itemById.get(node.id);
        if (item) {
            const position = {
                x: item.x ?? node.position.x + (item.dx ?? 0),
                y: item.y ?? node.position.y + (item.dy ?? 0),
            };
            return { ...node, position };
        }
        const groupDelta = node.metadata?.groupId ? groupDeltas.get(node.metadata.groupId) : undefined;
        if (!groupDelta) return node;
        return { ...node, position: { x: node.position.x + groupDelta.dx, y: node.position.y + groupDelta.dy } };
    });
}

function setGroupMembers(nodes: CanvasNodeData[], connections: CanvasConnection[], groupId: string, nodeIds: string[]) {
    const memberIds = new Set(nodeIds);
    const members = nodes.filter((node) => memberIds.has(node.id));
    const rect = members.length ? getGroupWrapRect(members) : null;
    const nextNodes = nodes.map((node) => {
        if (node.id === groupId && rect) return { ...node, position: { x: rect.x, y: rect.y }, width: rect.width, height: rect.height };
        if (memberIds.has(node.id)) return { ...node, metadata: { ...node.metadata, groupId } };
        if (node.metadata?.groupId === groupId) return { ...node, metadata: { ...node.metadata, groupId: undefined } };
        return node;
    });
    return { nodes: nextNodes, connections };
}

function validPosition(value: unknown): { x: number; y: number } | null {
    if (!value || typeof value !== "object") return null;
    const position = value as { x?: unknown; y?: unknown };
    return Number.isFinite(position.x) && Number.isFinite(position.y) ? { x: Number(position.x), y: Number(position.y) } : null;
}

function finiteNumber(value: unknown, fallback: number) {
    return value == null || !Number.isFinite(Number(value)) ? fallback : Number(value);
}

function positiveNumber(value: unknown, fallback: number) {
    const number = Number(value);
    return Number.isFinite(number) && number > 0 ? number : fallback;
}

function opLabel(type: string) {
    return i18n.t(`canvas.agentOps.${type}`, { defaultValue: type });
}

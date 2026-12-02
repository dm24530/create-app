import { nanoid } from "nanoid";

import type { VideoFissionMaterial, VideoFissionWorkspace } from "@/types/video-fission";

export function addMaterial(workspace: VideoFissionWorkspace, material: Omit<VideoFissionMaterial, "id" | "createdAt">): VideoFissionWorkspace {
    const existing = workspace.materials.find((item) =>
        item.asset.id === material.asset.id
        || (Boolean(item.asset.storageKey) && item.asset.storageKey === material.asset.storageKey),
    );
    if (existing) {
        return {
            ...workspace,
            materials: workspace.materials.map((item) => item.id === existing.id ? { ...item, name: material.name || item.name, tags: Array.from(new Set([...item.tags, ...material.tags])) } : item),
            updatedAt: Date.now(),
        };
    }
    const item: VideoFissionMaterial = { ...material, id: nanoid(), createdAt: Date.now() };
    return { ...workspace, materials: [item, ...workspace.materials], updatedAt: Date.now() };
}

export function removeMaterial(workspace: VideoFissionWorkspace, materialId: string): VideoFissionWorkspace {
    return { ...workspace, materials: workspace.materials.filter((item) => item.id !== materialId), updatedAt: Date.now() };
}

export function materialsForKind(workspace: VideoFissionWorkspace, kind: VideoFissionMaterial["kind"]): VideoFissionMaterial[] {
    return workspace.materials.filter((item) => item.kind === kind);
}


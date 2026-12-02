import { nanoid } from "nanoid";

import type { VideoFissionMaterial, VideoFissionTask, VideoFissionTaskStatus, VideoFissionTaskType } from "@/types/video-fission";

export function createTask(input: { type: VideoFissionTaskType; shotId?: string; versionId?: string; model?: string; provider?: string; taskId?: string }): VideoFissionTask {
    const now = Date.now();
    return {
        id: nanoid(),
        type: input.type,
        status: "queued",
        shotId: input.shotId,
        versionId: input.versionId,
        model: input.model,
        provider: input.provider,
        task: input.taskId ? { id: input.taskId, provider: "openai", model: input.model || "" } : undefined,
        createdAt: now,
        updatedAt: now,
    };
}

export function updateTask(tasks: VideoFissionTask[], taskId: string, patch: Partial<Pick<VideoFissionTask, "status" | "progress" | "error" | "task" | "provider" | "model">>): VideoFissionTask[] {
    return tasks.map((task) => task.id === taskId ? { ...task, ...patch, id: task.id, updatedAt: Date.now() } : task);
}

export function taskStatusLabel(status: VideoFissionTaskStatus): string {
    return { queued: "排队中", running: "执行中", completed: "已完成", failed: "失败", canceled: "已取消" }[status];
}

export function isActiveTask(task: VideoFissionTask): boolean {
    return task.status === "queued" || task.status === "running";
}

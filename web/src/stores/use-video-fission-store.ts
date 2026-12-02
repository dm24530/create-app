import { create } from "zustand";

import { addMaterial as addWorkspaceMaterial, removeMaterial as removeWorkspaceMaterial } from "@/lib/video-fission/materials";
import { createEmptyProject, createEmptyWorkspace, updateDesignShot } from "@/lib/video-fission/plan";
import { updateTask } from "@/lib/video-fission/tasks";
import { reflowShotsForVoice, voiceTimelineError } from "@/lib/video-fission/timeline";
import { createVersionFromDesign, duplicateVersion } from "@/lib/video-fission/versions";
import { loadVideoFissionWorkspace, saveVideoFissionWorkspace } from "@/services/video-fission/storage";
import { useUserStore } from "@/stores/use-user-store";
import type {
    VideoFissionAbVariant,
    VideoFissionAsset,
    VideoFissionBrief,
    VideoFissionComplianceReport,
    VideoFissionDesignDoc,
    VideoFissionDesignPatch,
    VideoFissionMaterial,
    VideoFissionProject,
    VideoFissionQualityReport,
    VideoFissionRenderSettings,
    VideoFissionShot,
    VideoFissionShotPatch,
    VideoFissionTask,
    VideoFissionVersion,
    VideoFissionWorkspace,
} from "@/types/video-fission";

type VideoFissionStore = {
    workspace: VideoFissionWorkspace;
    loading: boolean;
    saving: boolean;
    error: string;
    load: () => Promise<void>;
    createProject: (name?: string) => string;
    selectProject: (projectId: string) => void;
    deleteProject: (projectId: string) => void;
    updateProject: (projectId: string, updater: (project: VideoFissionProject) => VideoFissionProject) => void;
    updateBrief: (projectId: string, patch: Partial<VideoFissionBrief>) => void;
    setSourceVideo: (projectId: string, asset: VideoFissionAsset | undefined) => void;
    addProductImages: (projectId: string, assets: VideoFissionAsset[]) => void;
    removeProductImage: (projectId: string, assetId: string) => void;
    setFrames: (projectId: string, assets: VideoFissionAsset[]) => void;
    setAnalysis: (projectId: string, analysis: VideoFissionProject["analysis"]) => void;
    setDesignDoc: (projectId: string, designDoc: VideoFissionDesignDoc) => void;
    updateDesign: (projectId: string, patch: VideoFissionDesignPatch) => void;
    updateShot: (projectId: string, shotId: string, patch: VideoFissionShotPatch) => void;
    setShotState: (projectId: string, shotId: string, patch: Partial<VideoFissionShot>) => void;
    addGeneratedVideo: (projectId: string, asset: VideoFissionAsset) => void;
    addKeyframe: (projectId: string, asset: VideoFissionAsset) => void;
    addVoiceover: (projectId: string, asset: VideoFissionAsset) => void;
    setBgm: (projectId: string, asset: VideoFissionAsset | undefined) => void;
    setVoiceReference: (projectId: string, asset: VideoFissionAsset | undefined) => void;
    setVoiceStyle: (projectId: string, patch: Partial<VideoFissionProject["voiceStyle"]>) => void;
    setOutputVideo: (projectId: string, asset: VideoFissionAsset | undefined) => void;
    setVersionOutput: (projectId: string, versionId: string, asset: VideoFissionAsset | undefined) => void;
    setModels: (projectId: string, patch: { textModel?: string; imageModel?: string; videoModel?: string; audioModel?: string }) => void;
    setStage: (projectId: string, stage: VideoFissionProject["stage"]) => void;
    setTimelineMode: (projectId: string, mode: VideoFissionProject["timelineMode"]) => void;
    reflowVoiceTimeline: (projectId: string) => void;
    setRenderSettings: (projectId: string, patch: Partial<VideoFissionRenderSettings>) => void;
    setAudioSettings: (projectId: string, patch: Partial<VideoFissionProject["audioSettings"]>) => void;
    setBudget: (projectId: string, patch: Partial<VideoFissionProject["budget"]>) => void;
    setQuality: (projectId: string, quality: VideoFissionQualityReport | undefined) => void;
    setCompliance: (projectId: string, compliance: VideoFissionComplianceReport | undefined) => void;
    setAbVariants: (projectId: string, variants: VideoFissionAbVariant[]) => void;
    updateAbVariant: (projectId: string, variantId: string, patch: Partial<VideoFissionAbVariant>) => void;
    saveCurrentVersion: (projectId: string, name?: string) => string | undefined;
    duplicateActiveVersion: (projectId: string) => string | undefined;
    selectVersion: (projectId: string, versionId: string) => void;
    addTasks: (projectId: string, tasks: VideoFissionTask[]) => void;
    updateTaskState: (projectId: string, taskId: string, patch: Partial<Pick<VideoFissionTask, "status" | "progress" | "error" | "task" | "provider" | "model">>) => void;
    clearCompletedTasks: (projectId: string) => void;
    addMaterial: (material: Omit<VideoFissionMaterial, "id" | "createdAt">) => void;
    removeMaterial: (materialId: string) => void;
    importMaterial: (projectId: string, material: VideoFissionMaterial) => void;
};

let saveQueue: Promise<void> = Promise.resolve();

function currentUserId() {
    const id = Number(useUserStore.getState().user?.id);
    return Number.isFinite(id) && id > 0 ? id : 0;
}

function queueSave(workspace: VideoFissionWorkspace, set: (patch: Partial<VideoFissionStore>) => void) {
    set({ saving: true });
    saveQueue = saveQueue
        .then(() => saveVideoFissionWorkspace(workspace))
        .catch((error) => set({ error: error instanceof Error ? error.message : String(error) }))
        .finally(() => set({ saving: false }));
    return saveQueue;
}

function updateWorkspaceProject(workspace: VideoFissionWorkspace, projectId: string, updater: (project: VideoFissionProject) => VideoFissionProject) {
    return {
        ...workspace,
        projects: workspace.projects.map((project) => project.id === projectId ? { ...updater(project), updatedAt: Date.now() } : project),
        updatedAt: Date.now(),
    };
}

function syncVersion(project: VideoFissionProject, designDoc: VideoFissionDesignDoc): VideoFissionVersion[] {
    if (!project.activeVersionId) return project.versions;
    return project.versions.map((version) => version.id === project.activeVersionId ? { ...version, designDoc, updatedAt: Date.now() } : version);
}

export const useVideoFissionStore = create<VideoFissionStore>((set, get) => ({
    workspace: createEmptyWorkspace(),
    loading: false,
    saving: false,
    error: "",
    load: async () => {
        set({ loading: true, error: "" });
        try {
            let workspace = await loadVideoFissionWorkspace();
            if (!workspace.projects.length) {
                const project = createEmptyProject(currentUserId(), "视频裂变 1");
                workspace = { ...workspace, projects: [project], activeProjectId: project.id, updatedAt: Date.now() };
                void queueSave(workspace, set);
            }
            set({ workspace, loading: false });
        } catch (error) {
            set({ error: error instanceof Error ? error.message : String(error), loading: false });
        }
    },
    createProject: (name) => {
        const project = createEmptyProject(currentUserId(), name?.trim() || "未命名视频裂变");
        const workspace: VideoFissionWorkspace = {
            ...get().workspace,
            projects: [project, ...get().workspace.projects],
            activeProjectId: project.id,
            updatedAt: Date.now(),
        };
        set({ workspace });
        void queueSave(workspace, set);
        return project.id;
    },
    selectProject: (projectId) => {
        if (!get().workspace.projects.some((project) => project.id === projectId)) return;
        const workspace = { ...get().workspace, activeProjectId: projectId, updatedAt: Date.now() };
        set({ workspace });
        void queueSave(workspace, set);
    },
    deleteProject: (projectId) => {
        const projects = get().workspace.projects.filter((project) => project.id !== projectId);
        const workspace = { ...get().workspace, projects, activeProjectId: get().workspace.activeProjectId === projectId ? projects[0]?.id : get().workspace.activeProjectId, updatedAt: Date.now() };
        set({ workspace });
        void queueSave(workspace, set);
    },
    updateProject: (projectId, updater) => {
        const workspace = updateWorkspaceProject(get().workspace, projectId, updater);
        set({ workspace });
        void queueSave(workspace, set);
    },
    updateBrief: (projectId, patch) => get().updateProject(projectId, (project) => ({ ...project, brief: { ...project.brief, ...patch } })),
    setSourceVideo: (projectId, asset) => get().updateProject(projectId, (project) => ({ ...project, sourceVideo: asset, frames: [], keyframes: [], analysis: undefined, designDoc: undefined, versions: [], activeVersionId: undefined, generatedVideos: [], outputVideo: undefined, stage: "setup" })),
    addProductImages: (projectId, assets) => get().updateProject(projectId, (project) => ({ ...project, productImages: [...project.productImages, ...assets].slice(0, 8) })),
    removeProductImage: (projectId, assetId) => get().updateProject(projectId, (project) => ({ ...project, productImages: project.productImages.filter((asset) => asset.id !== assetId) })),
    setFrames: (projectId, assets) => get().updateProject(projectId, (project) => ({ ...project, frames: assets })),
    setAnalysis: (projectId, analysis) => get().updateProject(projectId, (project) => ({ ...project, analysis, stage: analysis ? "analyzed" : project.stage })),
    setDesignDoc: (projectId, designDoc) => get().updateProject(projectId, (project) => {
        const version = createVersionFromDesign({ name: `版本 ${project.versions.length + 1}`, designDoc, renderSettings: project.renderSettings, audioSettings: project.audioSettings });
        return { ...project, designDoc, versions: [...project.versions, version], activeVersionId: version.id, stage: "design_ready" };
    }),
    updateDesign: (projectId, patch) => get().updateProject(projectId, (project) => {
        if (!project.designDoc) return project;
        const designDoc = { ...project.designDoc, ...patch, revision: project.designDoc.revision + 1 };
        return { ...project, designDoc, versions: syncVersion(project, designDoc) };
    }),
    updateShot: (projectId, shotId, patch) => get().updateProject(projectId, (project) => {
        if (!project.designDoc) return project;
        const designDoc = updateDesignShot(project.designDoc, shotId, patch);
        return { ...project, designDoc, versions: syncVersion(project, designDoc) };
    }),
    setShotState: (projectId, shotId, patch) => get().updateProject(projectId, (project) => {
        if (!project.designDoc) return project;
        const designDoc = { ...project.designDoc, shots: project.designDoc.shots.map((shot) => shot.id === shotId ? { ...shot, ...patch, id: shot.id } : shot) };
        return { ...project, designDoc, versions: syncVersion(project, designDoc) };
    }),
    addGeneratedVideo: (projectId, asset) => get().updateProject(projectId, (project) => ({ ...project, generatedVideos: [...project.generatedVideos.filter((item) => item.id !== asset.id), asset] })),
    addKeyframe: (projectId, asset) => get().updateProject(projectId, (project) => ({ ...project, keyframes: [...project.keyframes.filter((item) => item.id !== asset.id), asset] })),
    addVoiceover: (projectId, asset) => get().updateProject(projectId, (project) => ({ ...project, voiceovers: [...project.voiceovers.filter((item) => item.id !== asset.id), asset] })),
    setBgm: (projectId, asset) => get().updateProject(projectId, (project) => ({ ...project, bgm: asset, audioSettings: { ...project.audioSettings, bgmAssetId: asset?.id } })),
    setVoiceReference: (projectId, asset) => get().updateProject(projectId, (project) => ({ ...project, voiceReference: asset, voiceStyle: { ...project.voiceStyle, referenceAssetId: asset?.id, enabled: Boolean(asset) } })),
    setVoiceStyle: (projectId, patch) => get().updateProject(projectId, (project) => ({ ...project, voiceStyle: { ...project.voiceStyle, ...patch } })),
    setOutputVideo: (projectId, asset) => get().updateProject(projectId, (project) => {
        const versions = project.activeVersionId ? project.versions.map((version) => version.id === project.activeVersionId ? { ...version, outputVideo: asset, updatedAt: Date.now() } : version) : project.versions;
        return { ...project, outputVideo: asset, versions, stage: asset ? "ready" : project.stage };
    }),
    setVersionOutput: (projectId, versionId, asset) => get().updateProject(projectId, (project) => ({ ...project, versions: project.versions.map((version) => version.id === versionId ? { ...version, outputVideo: asset, updatedAt: Date.now() } : version) })),
    setModels: (projectId, patch) => get().updateProject(projectId, (project) => ({ ...project, ...patch })),
    setStage: (projectId, stage) => get().updateProject(projectId, (project) => ({ ...project, stage })),
    setTimelineMode: (projectId, timelineMode) => get().updateProject(projectId, (project) => ({ ...project, timelineMode })),
    reflowVoiceTimeline: (projectId) => get().updateProject(projectId, (project) => {
        if (!project.designDoc) return project;
        const reflow = reflowShotsForVoice(project.designDoc.shots, project.timelineMode);
        const overflow = new Set(reflow.overflowShotIds);
        const shots = reflow.shots.map((shot) => {
            if (overflow.has(shot.id)) return { ...shot, error: voiceTimelineError(shot) };
            if (shot.error?.includes("超过锁定镜头")) return { ...shot, error: undefined };
            return shot;
        });
        const designDoc = { ...project.designDoc, revision: project.designDoc.revision + 1, shots };
        return { ...project, designDoc, versions: syncVersion(project, designDoc) };
    }),
    setRenderSettings: (projectId, patch) => get().updateProject(projectId, (project) => ({ ...project, renderSettings: { ...project.renderSettings, ...patch } })),
    setAudioSettings: (projectId, patch) => get().updateProject(projectId, (project) => ({ ...project, audioSettings: { ...project.audioSettings, ...patch } })),
    setBudget: (projectId, patch) => get().updateProject(projectId, (project) => ({ ...project, budget: { ...project.budget, ...patch } })),
    setQuality: (projectId, quality) => get().updateProject(projectId, (project) => ({ ...project, quality })),
    setCompliance: (projectId, compliance) => get().updateProject(projectId, (project) => ({ ...project, compliance })),
    setAbVariants: (projectId, abVariants) => get().updateProject(projectId, (project) => ({ ...project, abVariants })),
    updateAbVariant: (projectId, variantId, patch) => get().updateProject(projectId, (project) => ({ ...project, abVariants: project.abVariants.map((variant) => variant.id === variantId ? { ...variant, ...patch } : variant) })),
    saveCurrentVersion: (projectId, name) => {
        const project = get().workspace.projects.find((item) => item.id === projectId);
        if (!project?.designDoc) return undefined;
        const version = createVersionFromDesign({ name: name || `版本 ${project.versions.length + 1}`, designDoc: project.designDoc, renderSettings: project.renderSettings, audioSettings: project.audioSettings });
        get().updateProject(projectId, (current) => ({ ...current, versions: [...current.versions, version], activeVersionId: version.id }));
        return version.id;
    },
    duplicateActiveVersion: (projectId) => {
        const project = get().workspace.projects.find((item) => item.id === projectId);
        const active = project?.versions.find((version) => version.id === project.activeVersionId);
        if (!project || !active) return undefined;
        const duplicate = duplicateVersion(active);
        get().updateProject(projectId, (current) => ({ ...current, versions: [...current.versions, duplicate], activeVersionId: duplicate.id, designDoc: duplicate.designDoc }));
        return duplicate.id;
    },
    selectVersion: (projectId, versionId) => get().updateProject(projectId, (project) => {
        const version = project.versions.find((item) => item.id === versionId);
        return version ? { ...project, activeVersionId: versionId, designDoc: version.designDoc, renderSettings: version.renderSettings, audioSettings: version.audioSettings, stage: "design_ready" } : project;
    }),
    addTasks: (projectId, tasks) => get().updateProject(projectId, (project) => ({ ...project, tasks: [...tasks, ...project.tasks].slice(0, 100) })),
    updateTaskState: (projectId, taskId, patch) => get().updateProject(projectId, (project) => ({ ...project, tasks: updateTask(project.tasks, taskId, patch) })),
    clearCompletedTasks: (projectId) => get().updateProject(projectId, (project) => ({ ...project, tasks: project.tasks.filter((task) => task.status !== "completed" && task.status !== "canceled") })),
    addMaterial: (material) => {
        const workspace = addWorkspaceMaterial(get().workspace, material);
        set({ workspace });
        void queueSave(workspace, set);
    },
    removeMaterial: (materialId) => {
        const workspace = removeWorkspaceMaterial(get().workspace, materialId);
        set({ workspace });
        void queueSave(workspace, set);
    },
    importMaterial: (projectId, material) => get().updateProject(projectId, (project) => {
        if (material.kind === "product_image") return { ...project, productImages: [...project.productImages.filter((asset) => asset.id !== material.asset.id), material.asset] };
        if (material.kind === "reference_video") return { ...project, sourceVideo: material.asset };
        if (material.kind === "bgm") return { ...project, audioSettings: { ...project.audioSettings, bgmAssetId: material.asset.id } };
        return project;
    }),
}));





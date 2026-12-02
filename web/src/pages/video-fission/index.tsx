import { useEffect, useMemo, useRef, useState } from "react";
import { App, Button, Drawer, Input } from "antd";
import { Loader2, Save } from "lucide-react";
import { nanoid } from "nanoid";
import { saveAs } from "file-saver";

import { VideoFissionAdvancedPanel } from "@/components/video-fission/advanced-panel";
import { VideoFissionDesignPanel } from "@/components/video-fission/design-panel";
import { VideoFissionProjectRail } from "@/components/video-fission/project-rail";
import { VideoFissionSetupPanel } from "@/components/video-fission/setup-panel";
import { budgetGate } from "@/lib/video-fission/budget";
import { scanVideoFissionCompliance } from "@/lib/video-fission/compliance";
import { buildUniformShotPlan, createFallbackDesignDoc } from "@/lib/video-fission/plan";
import { runVideoFissionQc } from "@/lib/video-fission/qc";
import { createTask } from "@/lib/video-fission/tasks";
import { voiceTimelineError } from "@/lib/video-fission/timeline";
import { applyTemplateToDesign } from "@/lib/video-fission/templates";
import { createAbVersionSet } from "@/lib/video-fission/versions";
import { analyzeSourceVideo } from "@/services/video-fission/analysis";
import { generateShotVoiceover, uploadBgm } from "@/services/video-fission/audio";
import { composeVideoFissionRoughCut } from "@/services/video-fission/composer";
import { desktopVideoFissionRendererAvailable, renderVideoFissionWithDesktop } from "@/services/video-fission/desktop-renderer";
import { generateVideoFissionDesign } from "@/services/video-fission/design";
import { generateVideoFissionShot, resumeVideoFissionShotTask } from "@/services/video-fission/generation";
import { generateVideoFissionKeyframe } from "@/services/video-fission/keyframes";
import { analyzeVoiceReference, deriveVoiceStyleFromAnalysis } from "@/services/video-fission/voice-style";
import { uploadMediaFile } from "@/services/file-storage";
import { uploadImage } from "@/services/image-storage";
import { modelOptionLabel, selectableModelsByCapability, useEffectiveConfig } from "@/stores/use-config-store";
import { useVideoFissionStore } from "@/stores/use-video-fission-store";
import type {
    VideoFissionAsset,
    VideoFissionBrief,
    VideoFissionMaterial,
    VideoFissionProject,
    VideoFissionRenderSettings,
    VideoFissionShot,
    VideoFissionTask,
} from "@/types/video-fission";

const stageLabels: Record<VideoFissionProject["stage"], string> = {
    setup: "素材准备",
    analyzed: "已拆镜",
    design_ready: "设计稿待确认",
    generating: "镜头生成中",
    ready: "已成片",
    failed: "需要处理",
};

async function fileToSourceAsset(file: File): Promise<VideoFissionAsset> {
    if (!file.type.startsWith("video/")) throw new Error("请选择视频文件");
    if (file.size > 80 * 1024 * 1024) throw new Error("参考视频不能超过 80 MB");
    const uploaded = await uploadMediaFile(file, "fission-source");
    return { id: nanoid(), kind: "source_video", name: file.name, mimeType: uploaded.mimeType || file.type || "video/mp4", url: uploaded.url, storageKey: uploaded.storageKey, width: uploaded.width, height: uploaded.height, durationMs: uploaded.durationMs, bytes: uploaded.bytes, createdAt: Date.now() };
}

async function fileToProductAsset(file: File): Promise<VideoFissionAsset> {
    if (!file.type.startsWith("image/")) throw new Error("请选择图片文件");
    if (file.size > 20 * 1024 * 1024) throw new Error("单张商品图不能超过 20 MB");
    const uploaded = await uploadImage(file);
    return { id: nanoid(), kind: "product_image", name: file.name, mimeType: uploaded.mimeType || file.type || "image/jpeg", url: uploaded.url, storageKey: uploaded.storageKey, width: uploaded.width, height: uploaded.height, bytes: uploaded.bytes, createdAt: Date.now() };
}

export default function VideoFissionPage() {
    const { message, modal } = App.useApp();
    const config = useEffectiveConfig();
    const {
        workspace, loading, saving, load, createProject, selectProject, deleteProject, updateProject, updateBrief,
        setSourceVideo, addProductImages, removeProductImage, setFrames, setAnalysis, setDesignDoc, updateDesign,
        updateShot, setShotState, addGeneratedVideo, addKeyframe, addVoiceover, setBgm, setVoiceReference, setVoiceStyle, setOutputVideo, setVersionOutput,
        setModels, setStage, setTimelineMode, reflowVoiceTimeline, setRenderSettings, setAudioSettings, setBudget, setQuality, setCompliance,
        updateAbVariant, duplicateActiveVersion, selectVersion, addTasks, updateTaskState, clearCompletedTasks,
        addMaterial, removeMaterial, importMaterial,
    } = useVideoFissionStore();
    const [setupOpen, setSetupOpen] = useState(false);
    const [uploading, setUploading] = useState(false);
    const [analyzing, setAnalyzing] = useState(false);
    const [designBusy, setDesignBusy] = useState(false);
    const [generatingShotIds, setGeneratingShotIds] = useState<string[]>([]);
    const [generatingKeyframeShotIds, setGeneratingKeyframeShotIds] = useState<string[]>([]);
    const [generatingAudioIds, setGeneratingAudioIds] = useState<string[]>([]);
    const [voiceAnalysisBusy, setVoiceAnalysisBusy] = useState(false);
    const [composing, setComposing] = useState(false);
    const [renderingAb, setRenderingAb] = useState(false);
    const [analysisProgress, setAnalysisProgress] = useState(0);
    const [analysisLabel, setAnalysisLabel] = useState("");
    const [composeProgress, setComposeProgress] = useState<{ percent: number; label: string }>();
    const resumedTasks = useRef(new Set<string>());

    const activeProject = useMemo(() => workspace.projects.find((project) => project.id === workspace.activeProjectId) || workspace.projects[0], [workspace.activeProjectId, workspace.projects]);
    const busy = uploading || analyzing || designBusy || generatingShotIds.length > 0 || generatingKeyframeShotIds.length > 0 || generatingAudioIds.length > 0 || composing || renderingAb;
    const productionStatus = useMemo(() => {
        const shots = activeProject?.designDoc?.shots || [];
        const readyShots = shots.filter((shot) => shot.status === "ready").length;
        const voiceReady = shots.filter((shot) => Boolean(shot.voiceoverAssetId)).length;
        const overflow = activeProject?.timelineMode === "reference-locked"
            ? shots.map(voiceTimelineError).filter(Boolean).length
            : 0;
        const queueCount = shots.filter((shot) => !shot.locked && shot.status !== "ready").length;
        const estimate = activeProject ? budgetGate(activeProject.budget, queueCount) : undefined;
        const runningTasks = activeProject?.tasks.filter((task) => task.status === "queued" || task.status === "running").length || 0;
        const qcIssues = activeProject?.quality?.issues.filter((issue) => issue.severity !== "info").length || 0;
        return { shots, readyShots, voiceReady, overflow, queueCount, estimate, runningTasks, qcIssues };
    }, [activeProject]);    const rendererAvailable = useMemo(() => desktopVideoFissionRendererAvailable(), []);
    const textModelOptions = useMemo(() => selectableModelsByCapability(config, "text").map((value) => ({ value, label: modelOptionLabel(config, value) })), [config]);
    const videoModelOptions = useMemo(() => selectableModelsByCapability(config, "video").map((value) => ({ value, label: modelOptionLabel(config, value) })), [config]);
    const imageModelOptions = useMemo(() => selectableModelsByCapability(config, "image").map((value) => ({ value, label: modelOptionLabel(config, value) })), [config]);
    const audioModelOptions = useMemo(() => selectableModelsByCapability(config, "audio").map((value) => ({ value, label: modelOptionLabel(config, value) })), [config]);

    useEffect(() => { void load(); }, [load]);


    const handleCreate = () => { createProject(`视频裂变 ${workspace.projects.length + 1}`); setSetupOpen(false); };
    const handleDelete = (projectId: string) => modal.confirm({ title: "删除这个视频裂变项目？", content: "项目记录会从本机删除，已生成素材文件暂不清理。", okText: "删除", okButtonProps: { danger: true }, cancelText: "取消", onOk: () => deleteProject(projectId) });

    const handleSourceFile = async (file: File) => {
        if (!activeProject) return;
        setUploading(true);
        try {
            const asset = await fileToSourceAsset(file);
            setSourceVideo(activeProject.id, asset);
            updateProject(activeProject.id, (project) => ({ ...project, name: project.name.startsWith("视频裂变 ") ? file.name.replace(/\.[^.]+$/, "") : project.name, generatedVideos: [], outputVideo: undefined }));
            setAnalysisProgress(0); setAnalysisLabel(""); setSetupOpen(false);
            message.success("参考视频已保存到本机");
        } catch (error) { message.error(error instanceof Error ? error.message : String(error)); }
        finally { setUploading(false); }
    };

    const handleProductFiles = async (files: File[]) => {
        if (!activeProject || !files.length) return;
        setUploading(true);
        try {
            const available = Math.max(0, 8 - activeProject.productImages.length);
            const assets = await Promise.all(files.slice(0, available).map(fileToProductAsset));
            if (assets.length) addProductImages(activeProject.id, assets);
            if (files.length > available) message.warning(`商品图最多保留 8 张，已忽略 ${files.length - available} 张`);
        } catch (error) { message.error(error instanceof Error ? error.message : String(error)); }
        finally { setUploading(false); }
    };

    const handleAnalyze = async () => {
        if (!activeProject?.sourceVideo) return;
        setAnalyzing(true); setAnalysisProgress(0); setAnalysisLabel("准备分析");
        try {
            const result = await analyzeSourceVideo(activeProject.sourceVideo, (percent, label) => { setAnalysisProgress(percent); setAnalysisLabel(label); });
            setFrames(activeProject.id, result.frames);
            setAnalysis(activeProject.id, result.analysis);
            updateProject(activeProject.id, (project) => ({ ...project, designDoc: undefined, versions: [], activeVersionId: undefined, generatedVideos: [], outputVideo: undefined }));
            message.success(result.analysis.summary);
        } catch (error) { setStage(activeProject.id, "failed"); message.error(error instanceof Error ? error.message : String(error)); }
        finally { setAnalyzing(false); }
    };

    const handleGenerateDesign = async () => {
        if (!activeProject?.analysis || !activeProject.sourceVideo) return;
        if (!activeProject.productImages.length) { message.warning("请先上传至少一张商品图"); return; }
        const plan = activeProject.analysis.sourceShots.length ? activeProject.analysis.sourceShots : buildUniformShotPlan(activeProject.analysis.durationMs / 1000, 6);
        if (!plan.length) { message.error("参考片没有可用的镜头结构"); return; }
        setDesignBusy(true);
        try {
            const design = await generateVideoFissionDesign({ config, brief: activeProject.brief, plan, frames: activeProject.frames, productImages: activeProject.productImages });
            setDesignDoc(activeProject.id, design); setSetupOpen(false); message.success("AI 设计文档已生成，请确认镜头和文案");
        } catch (error) {
            const fallback = createFallbackDesignDoc({ brief: activeProject.brief, plan, frameAssetIds: activeProject.frames.map((frame) => frame.id) });
            setDesignDoc(activeProject.id, fallback); setSetupOpen(false);
            message.warning(`AI 设计生成失败，已切换为本地模板：${error instanceof Error ? error.message : String(error)}`);
        } finally { setDesignBusy(false); }
    };

    const updateTaskRecord = (projectId: string, taskId: string, patch: Partial<Pick<VideoFissionTask, "status" | "progress" | "error" | "task" | "provider" | "model">>) => updateTaskState(projectId, taskId, patch);

    const generateOne = async (project: VideoFissionProject, shot: VideoFissionShot) => {
        if (shot.locked) return false;
        const taskRecord = createTask({ type: "video", shotId: shot.id, versionId: project.activeVersionId, model: project.videoModel || config.videoModel || config.model });
        addTasks(project.id, [taskRecord]); updateTaskRecord(project.id, taskRecord.id, { status: "running" });
        setGeneratingShotIds((ids) => Array.from(new Set([...ids, shot.id])));
        setShotState(project.id, shot.id, { status: "queued", error: undefined, task: undefined });
        try {
            const result = await generateVideoFissionShot({
                config, project, shot,
                onStatus: (status, task) => {
                    setShotState(project.id, shot.id, { status: status === "queued" ? "queued" : "generating", task, error: undefined });
                    if (task) updateTaskRecord(project.id, taskRecord.id, { task, provider: task.provider, model: task.model, status: "running" });
                },
            });
            addGeneratedVideo(project.id, result.asset);
            setShotState(project.id, shot.id, { status: "ready", generatedAssetId: result.asset.id, task: result.task, error: undefined });
            updateTaskRecord(project.id, taskRecord.id, { status: "completed", progress: 100, task: result.task, provider: result.task.provider, model: result.task.model });
            return true;
        } catch (error) {
            setShotState(project.id, shot.id, { status: "failed", error: error instanceof Error ? error.message : String(error) });
            updateTaskRecord(project.id, taskRecord.id, { status: "failed", error: error instanceof Error ? error.message : String(error) });
            return false;
        } finally { setGeneratingShotIds((ids) => ids.filter((id) => id !== shot.id)); }
    };

    const confirmAndGenerate = (project: VideoFissionProject, shot: VideoFissionShot) => {
        if (shot.locked) { message.warning("此镜已锁定，请先解锁"); return; }
        const model = project.videoModel || config.videoModel || config.model || "默认视频模型";
        modal.confirm({ title: `生成第 ${shot.index} 镜？`, content: `将调用视频模型 ${modelOptionLabel(config, model)}，按后台模型价格计费。商品图和关键帧会作为参考素材。`, okText: "确认生成", cancelText: "取消", onOk: async () => { const ok = await generateOne(project, shot); if (ok) message.success(`第 ${shot.index} 镜已生成`); else message.error(`第 ${shot.index} 镜生成失败`); } });
    };

    const handleGenerateAll = () => {
        if (!activeProject?.designDoc) return;
        const queue = activeProject.designDoc.shots.filter((shot) => !shot.locked && shot.status !== "ready");
        if (!queue.length) { message.info("没有可生成的未锁定镜头"); return; }
        const gate = budgetGate(activeProject.budget, queue.length);
        if (!gate.ok) { message.error(gate.message); return; }
        const model = activeProject.videoModel || config.videoModel || config.model || "默认视频模型";
        modal.confirm({ title: `批量生成 ${queue.length} 个镜头？`, content: `${gate.message}。将依次调用 ${modelOptionLabel(config, model)}，锁定和已完成镜头会跳过。`, okText: "开始生成", cancelText: "取消", onOk: async () => {
            setStage(activeProject.id, "generating"); let success = 0; let failed = 0;
            for (const queuedShot of queue) {
                const latest = useVideoFissionStore.getState().workspace.projects.find((project) => project.id === activeProject.id);
                const latestShot = latest?.designDoc?.shots.find((shot) => shot.id === queuedShot.id);
                if (!latest || !latestShot || latestShot.locked) continue;
                if (await generateOne(latest, latestShot)) success += 1; else failed += 1;
            }
            setStage(activeProject.id, failed ? "failed" : "design_ready"); message.success(`镜头生成完成：成功 ${success}，失败 ${failed}`);
        } });
    };

    const handleGenerateKeyframe = (shotId: string) => {
        if (!activeProject?.designDoc) return;
        const shot = activeProject.designDoc.shots.find((item) => item.id === shotId);
        if (!shot || shot.locked) return;
        modal.confirm({ title: `生成第 ${shot.index} 镜关键帧？`, content: "将调用现有图片模型，参考商品图和原片镜头帧。", okText: "生成", cancelText: "取消", onOk: async () => {
            const taskRecord = createTask({ type: "keyframe", shotId, versionId: activeProject.activeVersionId, model: activeProject.imageModel || config.imageModel });
            addTasks(activeProject.id, [taskRecord]); updateTaskRecord(activeProject.id, taskRecord.id, { status: "running" });
            setGeneratingKeyframeShotIds((ids) => [...ids, shotId]);
            try {
                const asset = await generateVideoFissionKeyframe({ config, project: activeProject, shot });
                addKeyframe(activeProject.id, asset); updateShot(activeProject.id, shotId, { keyframeAssetId: asset.id });
                updateTaskRecord(activeProject.id, taskRecord.id, { status: "completed", progress: 100 });
                message.success("关键帧已生成");
            } catch (error) { updateTaskRecord(activeProject.id, taskRecord.id, { status: "failed", error: error instanceof Error ? error.message : String(error) }); message.error(error instanceof Error ? error.message : String(error)); }
            finally { setGeneratingKeyframeShotIds((ids) => ids.filter((id) => id !== shotId)); }
        } });
    };

    const generateVoiceover = async (project: VideoFissionProject, shot: VideoFissionShot) => {
        const taskRecord = createTask({ type: "audio", shotId: shot.id, versionId: project.activeVersionId, model: project.audioModel || config.audioModel });
        addTasks(project.id, [taskRecord]); updateTaskRecord(project.id, taskRecord.id, { status: "running" });
        setGeneratingAudioIds((ids) => Array.from(new Set([...ids, shot.id])));
        try {
            const asset = await generateShotVoiceover({ config, project, shot });
            addVoiceover(project.id, asset); updateShot(project.id, shot.id, { voiceoverAssetId: asset.id, audioDurationMs: asset.durationMs }); reflowVoiceTimeline(project.id);
            updateTaskRecord(project.id, taskRecord.id, { status: "completed", progress: 100 });
            return true;
        } catch (error) { updateTaskRecord(project.id, taskRecord.id, { status: "failed", error: error instanceof Error ? error.message : String(error) }); return false; }
        finally { setGeneratingAudioIds((ids) => ids.filter((id) => id !== shot.id)); }
    };

    const handleGenerateVoiceover = (shotId: string) => {
        if (!activeProject?.designDoc) return;
        const shot = activeProject.designDoc.shots.find((item) => item.id === shotId);
        if (!shot) return;
        void generateVoiceover(activeProject, shot).then((ok) => ok ? message.success("旁白已生成") : message.error("旁白生成失败，请查看任务中心"));
    };

    const handleGenerateAllVoiceovers = () => {
        if (!activeProject?.designDoc) return;
        const queue = activeProject.designDoc.shots.filter((shot) => shot.voiceover.trim() && !shot.voiceoverAssetId);
        if (!queue.length) { message.info("没有待生成旁白"); return; }
        modal.confirm({ title: `生成 ${queue.length} 个镜头旁白？`, content: "将调用现有 TTS 音频模型。", okText: "开始", cancelText: "取消", onOk: async () => { let ok = 0; for (const shot of queue) { const latest = useVideoFissionStore.getState().workspace.projects.find((project) => project.id === activeProject.id); const current = latest?.designDoc?.shots.find((item) => item.id === shot.id); if (latest && current && await generateVoiceover(latest, current)) ok += 1; } message.success(`旁白生成完成：${ok}/${queue.length}`); } });
    };

    const handleUploadVoiceReference = async (file: File) => {
        if (!activeProject) return;
        setVoiceAnalysisBusy(true);
        try {
            const { asset, analysis } = await analyzeVoiceReference(file);
            setVoiceReference(activeProject.id, asset);
            setVoiceStyle(activeProject.id, {
                ...deriveVoiceStyleFromAnalysis(analysis),
                enabled: true,
                referenceAssetId: asset.id,
                referenceDurationMs: analysis.durationMs,
                detectedPitchHz: analysis.pitchHz,
                detectedEnergy: analysis.energy,
                detectedBrightness: analysis.brightness,
            });
            message.success("本地声线分析完成");
        } catch (error) { message.error(error instanceof Error ? error.message : String(error)); }
        finally { setVoiceAnalysisBusy(false); }
    };

    const handleUploadBgm = async (file: File) => {
        if (!activeProject) return;
        try { const asset = await uploadBgm(file); setBgm(activeProject.id, asset); message.success("BGM 已上传"); }
        catch (error) { message.error(error instanceof Error ? error.message : String(error)); }
    };

    const handleUploadMaterial = async (file: File, kind: VideoFissionMaterial["kind"]) => {
        try {
            let asset: VideoFissionAsset;
            if (kind === "product_image" || kind === "logo") {
                const uploaded = await uploadImage(file);
                asset = { id: nanoid(), kind: kind === "logo" ? "logo" : "product_image", name: file.name, mimeType: uploaded.mimeType || file.type, url: uploaded.url, storageKey: uploaded.storageKey, width: uploaded.width, height: uploaded.height, bytes: uploaded.bytes, createdAt: Date.now() };
            } else if (kind === "bgm") asset = await uploadBgm(file);
            else {
                const uploaded = await uploadMediaFile(file, "fission-material-video");
                asset = { id: nanoid(), kind: "material_video", name: file.name, mimeType: uploaded.mimeType || file.type, url: uploaded.url, storageKey: uploaded.storageKey, width: uploaded.width, height: uploaded.height, durationMs: uploaded.durationMs, bytes: uploaded.bytes, createdAt: Date.now() };
            }
            addMaterial({ kind, name: file.name, asset, tags: [] }); message.success("已加入素材库");
        } catch (error) { message.error(error instanceof Error ? error.message : String(error)); }
    };

    const handleApplyTemplate = (templateId: string) => {
        if (!activeProject?.designDoc) return;
        setDesignDoc(activeProject.id, applyTemplateToDesign(activeProject.designDoc, templateId));
        message.success("模板结构已应用到新版本");
    };

    const handleCreateAbVersions = () => {
        if (!activeProject?.designDoc) return;
        const versions = createAbVersionSet({ baseDoc: activeProject.designDoc, versions: activeProject.versions, variants: activeProject.abVariants, renderSettings: activeProject.renderSettings, audioSettings: activeProject.audioSettings });
        if (!versions.length) { message.info("没有新的已启用 A/B 变体"); return; }
        updateProject(activeProject.id, (project) => ({ ...project, versions: [...project.versions, ...versions] }));
        message.success(`已创建 ${versions.length} 个 A/B 版本`);
    };

    const runQcForProject = (project: VideoFissionProject) => {
        const compliance = scanVideoFissionCompliance(project);
        const quality = runVideoFissionQc(project);
        setCompliance(project.id, compliance); setQuality(project.id, quality);
        return { compliance, quality };
    };

    const renderProject = async (project: VideoFissionProject, versionId?: string, manageBusy = true) => {
        const sourceVersion = versionId ? project.versions.find((version) => version.id === versionId) : undefined;
        const candidate: VideoFissionProject = sourceVersion ? { ...project, designDoc: sourceVersion.designDoc, renderSettings: sourceVersion.renderSettings, audioSettings: sourceVersion.audioSettings } : project;
        if (candidate.timelineMode === "reference-locked") {
            const overflow = candidate.designDoc?.shots.map(voiceTimelineError).find(Boolean);
            if (overflow) throw new Error(overflow);
        }
        const { quality } = runQcForProject(candidate);
        if (!versionId && quality.status === "fail" && quality.issues.some((issue) => issue.code === "missing-design")) throw new Error("请先生成设计文档");
        if (manageBusy) { setComposing(true); setComposeProgress({ percent: 0, label: rendererAvailable ? "准备 FFmpeg 渲染" : "准备浏览器合成" }); }
        try {
            const output = rendererAvailable
                ? await renderVideoFissionWithDesktop({ project: candidate, onProgress: (percent, label) => setComposeProgress({ percent, label }) })
                : await composeVideoFissionRoughCut({ project: candidate, onProgress: (percent, label) => setComposeProgress({ percent, label }) });
            if (versionId) setVersionOutput(project.id, versionId, output);
            else { setOutputVideo(project.id, output); setQuality(project.id, { ...quality, status: quality.status === "fail" ? "warning" : quality.status, outputVerified: true, checkedAt: Date.now() }); }
            return output;
        } finally { if (manageBusy) setComposing(false); }
    };

    const handleCompose = () => {
        if (!activeProject?.designDoc) return;
        const ready = activeProject.designDoc.shots.filter((shot) => shot.status === "ready").length;
        const missing = activeProject.designDoc.shots.length - ready;
        modal.confirm({ title: rendererAvailable ? "渲染 MP4 成片？" : "生成粗剪成片？", content: `${rendererAvailable ? "将使用桌面 FFmpeg 输出确定性 MP4。" : "浏览器将实时合成 WebM，请保持页面打开。"}${missing ? ` 当前有 ${missing} 个镜头未生成，将回退使用原片片段。` : ""}`, okText: "开始渲染", cancelText: "取消", onOk: async () => { try { await renderProject(activeProject); message.success("成片已生成"); } catch (error) { message.error(error instanceof Error ? error.message : String(error)); } } });
    };

    const handleRenderAbVersions = () => {
        if (!activeProject) return;
        const enabled = activeProject.abVariants.filter((variant) => variant.enabled);
        if (!enabled.length) { message.info("请先启用至少一个 A/B 变体"); return; }
        modal.confirm({ title: "批量渲染已启用 A/B 版本？", content: `将依次渲染 ${enabled.length} 个版本。若使用浏览器合成会按视频时长实时执行。`, okText: "开始", cancelText: "取消", onOk: async () => {
            setRenderingAb(true);
            try {
                const projectNow = useVideoFissionStore.getState().workspace.projects.find((item) => item.id === activeProject.id) || activeProject;
                if (!projectNow.designDoc) throw new Error("当前没有设计文档");
                const versions = createAbVersionSet({ baseDoc: projectNow.designDoc, versions: projectNow.versions, variants: projectNow.abVariants, renderSettings: projectNow.renderSettings, audioSettings: projectNow.audioSettings });
                const allVersions = [...projectNow.versions, ...versions];
                updateProject(projectNow.id, (project) => ({ ...project, versions: allVersions }));
                let ok = 0;
                for (const variant of enabled) {
                    const version = allVersions.find((item) => item.name.includes(variant.label));
                    if (!version) continue;
                    try { await renderProject({ ...projectNow, versions: allVersions }, version.id, false); ok += 1; } catch { /* continue */ }
                }
                message.success(`A/B 渲染完成：${ok}/${enabled.length}`);
            } finally { setRenderingAb(false); setComposing(false); }
        } });
    };

    const handleResumeTask = (taskId: string) => {
        if (!activeProject) return;
        const taskRecord = activeProject.tasks.find((task) => task.id === taskId);
        const shot = activeProject.designDoc?.shots.find((item) => item.id === taskRecord?.shotId);
        if (!taskRecord?.task || !shot) { message.warning("这个任务没有可恢复的远端任务 ID"); return; }
        modal.confirm({ title: "恢复这个视频任务？", content: "将重新查询远端任务状态并继续下载结果。", okText: "恢复", cancelText: "取消", onOk: async () => {
            setGeneratingShotIds((ids) => [...ids, shot.id]); updateTaskRecord(activeProject.id, taskId, { status: "running" });
            try {
                const asset = await resumeVideoFissionShotTask({ config, project: activeProject, shot, task: taskRecord.task! });
                addGeneratedVideo(activeProject.id, asset); setShotState(activeProject.id, shot.id, { status: "ready", generatedAssetId: asset.id, error: undefined });
                updateTaskRecord(activeProject.id, taskId, { status: "completed", progress: 100 }); message.success("任务已恢复并完成");
            } catch (error) { updateTaskRecord(activeProject.id, taskId, { status: "failed", error: error instanceof Error ? error.message : String(error) }); message.error(error instanceof Error ? error.message : String(error)); }
            finally { setGeneratingShotIds((ids) => ids.filter((id) => id !== shot.id)); }
        } });
    };

    const handleDownloadOutput = () => { if (!activeProject?.outputVideo) return; void fetch(activeProject.outputVideo.url).then((response) => response.blob()).then((blob) => saveAs(blob, activeProject.outputVideo?.name || "视频裂变成片.mp4")).catch((error) => message.error(error instanceof Error ? error.message : String(error))); };
    const handleBriefChange = (patch: Partial<VideoFissionBrief>) => { if (activeProject) updateBrief(activeProject.id, patch); };

    useEffect(() => {
        if (!activeProject?.designDoc) return;
        for (const task of activeProject.tasks) {
            if ((task.status === "queued" || task.status === "running") && task.task && task.shotId && !resumedTasks.current.has(task.id)) {
                resumedTasks.current.add(task.id);
                const shot = activeProject.designDoc.shots.find((item) => item.id === task.shotId);
                if (!shot) continue;
                updateTaskRecord(activeProject.id, task.id, { status: "running" });
                void resumeVideoFissionShotTask({ config, project: activeProject, shot, task: task.task })
                    .then((asset) => { addGeneratedVideo(activeProject.id, asset); setShotState(activeProject.id, shot.id, { status: "ready", generatedAssetId: asset.id, error: undefined }); updateTaskRecord(activeProject.id, task.id, { status: "completed", progress: 100 }); })
                    .catch((error) => updateTaskRecord(activeProject.id, task.id, { status: "failed", error: error instanceof Error ? error.message : String(error) }));
            }
        }
    }, [activeProject?.id, activeProject?.tasks, config]);

    if (loading && !activeProject) return <main className="flex h-full items-center justify-center"><Loader2 className="size-5 animate-spin text-stone-400" /></main>;

    const advancedPanel = activeProject ? (
        <VideoFissionAdvancedPanel
            project={activeProject}
            materials={workspace.materials}
            busy={busy}
            rendererAvailable={rendererAvailable}
            generatingAudioIds={generatingAudioIds}
            rendering={composing}
            renderingAb={renderingAb}
            onDuplicateVersion={() => { duplicateActiveVersion(activeProject.id); message.success("已复制当前版本"); }}
            onSelectVersion={(versionId) => selectVersion(activeProject.id, versionId)}
            onApplyTemplate={handleApplyTemplate}
            onUpdateAbVariant={(variantId, patch) => updateAbVariant(activeProject.id, variantId, patch)}
            onCreateAbVersions={handleCreateAbVersions}
            onRenderAbVersions={handleRenderAbVersions}
            onGenerateShot={(shotId) => { const shot = activeProject.designDoc?.shots.find((item) => item.id === shotId); if (shot) confirmAndGenerate(activeProject, shot); }}
            onGenerateVoiceover={handleGenerateVoiceover}
            onGenerateAllVoiceovers={handleGenerateAllVoiceovers}
            onUploadBgm={(file) => void handleUploadBgm(file)}
            onUploadVoiceReference={(file) => void handleUploadVoiceReference(file)}
            onUpdateVoiceStyle={(patch) => setVoiceStyle(activeProject.id, patch)}
            voiceAnalysisBusy={voiceAnalysisBusy}
            onUpdateAudio={(patch) => setAudioSettings(activeProject.id, patch)}
            onUpdateShot={(shotId, patch) => updateShot(activeProject.id, shotId, patch)}
            onUploadMaterial={(file, kind) => void handleUploadMaterial(file, kind)}
            onImportMaterial={(material) => importMaterial(activeProject.id, material)}
            onRemoveMaterial={removeMaterial}
            onUpdateRender={(patch: Partial<VideoFissionRenderSettings>) => setRenderSettings(activeProject.id, patch)}
            onUpdateBudget={(patch) => setBudget(activeProject.id, patch)}
            onRunQc={() => { const result = runQcForProject(activeProject); message.info(result.quality.status === "pass" ? "质检通过" : `发现 ${result.quality.issues.length} 个问题`); }}
            onRender={handleCompose}
            onResumeTask={handleResumeTask}
            onClearCompletedTasks={() => clearCompletedTasks(activeProject.id)}
        />
    ) : null;

    const setupPanel = activeProject ? (
        <VideoFissionSetupPanel
            project={activeProject}
            busy={busy}
            analyzing={analyzing}
            designBusy={designBusy}
            progress={analysisProgress}
            progressLabel={analysisLabel}
            textModelOptions={textModelOptions}
            videoModelOptions={videoModelOptions}
            imageModelOptions={imageModelOptions}
            audioModelOptions={audioModelOptions}
            onBriefChange={handleBriefChange}
            onSourceFile={(file) => void handleSourceFile(file)}
            onProductFiles={(files) => void handleProductFiles(files)}
            onRemoveProduct={(assetId) => removeProductImage(activeProject.id, assetId)}
            onAnalyze={() => void handleAnalyze()}
            onGenerateDesign={() => void handleGenerateDesign()}
            onModelChange={(patch) => setModels(activeProject.id, patch)}
        />
    ) : null;

    return (
        <main className="flex h-full min-h-0 bg-[#f7f5f2] text-stone-900 dark:bg-[#0c0a09] dark:text-stone-100">
            <VideoFissionProjectRail
                projects={workspace.projects}
                activeProjectId={activeProject?.id}
                onSelect={(projectId) => { selectProject(projectId); setSetupOpen(false); }}
                onCreate={handleCreate}
                onDelete={handleDelete}
            />
            <div className="flex min-w-0 flex-1 flex-col">
                {activeProject ? (
                    <>
                        <header className="flex min-h-16 flex-wrap items-center justify-between gap-3 border-b border-black/[0.06] bg-[#f7f5f2]/90 px-5 py-3 backdrop-blur-xl dark:border-white/[0.07] dark:bg-[#0c0a09]/90">
                            <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                    <Input
                                        key={`${activeProject.id}-${activeProject.name}`}
                                        defaultValue={activeProject.name}
                                        variant="borderless"
                                        onBlur={(event) => updateProject(activeProject.id, (project) => ({ ...project, name: event.target.value.trim() || project.name }))}
                                        className="!h-7 !max-w-[420px] !px-0 !text-base !font-semibold !tracking-[-0.02em]"
                                    />
                                    <span className="whitespace-nowrap rounded-full bg-stone-200/70 px-2 py-0.5 text-[9px] text-stone-500 dark:bg-white/[0.06] dark:text-stone-400">{stageLabels[activeProject.stage]}</span>
                                </div>
                                <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[10px] text-stone-400 dark:text-stone-500">
                                    <span>{activeProject.brief.productName || "待填写商品名称"}</span>
                                    <span>· {saving ? "正在保存" : "已自动保存"}</span>
                                    <span>· {rendererAvailable ? "FFmpeg MP4" : "浏览器 WebM"}</span>
                                    <span>· {activeProject.timelineMode === "reference-locked" ? "锁定原片切点" : "旁白驱动镜头"}</span>
                                </div>
                            </div>
                            <div className="flex items-center gap-2">
                                <Button onClick={() => setSetupOpen(true)}>素材与商品</Button>
                                <div className="hidden items-center gap-1.5 text-[10px] text-stone-400 lg:flex"><Save className="size-3" />本地优先</div>
                            </div>
                        </header>
                        <div className="thin-scrollbar min-h-0 flex-1 overflow-y-auto p-4 lg:p-5">
                            {!activeProject.designDoc ? setupPanel : (
                                <div className="space-y-4">
                                    <section className="sticky top-0 z-10 -mx-1 overflow-x-auto rounded-2xl border border-black/[0.07] bg-white/90 px-3 py-2.5 backdrop-blur-xl dark:border-white/[0.08] dark:bg-stone-950/90">
                                        <div className="flex min-w-max items-center gap-2 text-[10px]">
                                            <span className="rounded-full bg-stone-100 px-2.5 py-1 font-medium text-stone-600 dark:bg-white/[0.05] dark:text-stone-300">{activeProject.timelineMode === "reference-locked" ? "锁镜模式" : "旁白驱动"}</span>
                                            <span className="rounded-full bg-stone-100 px-2.5 py-1 text-stone-600 dark:bg-white/[0.05] dark:text-stone-300">镜头 {productionStatus.readyShots}/{productionStatus.shots.length}</span>
                                            <span className="rounded-full bg-stone-100 px-2.5 py-1 text-stone-600 dark:bg-white/[0.05] dark:text-stone-300">旁白 {productionStatus.voiceReady}/{productionStatus.shots.length}</span>
                                            <span className={`rounded-full px-2.5 py-1 ${productionStatus.overflow ? "bg-red-50 text-red-600 dark:bg-red-500/10 dark:text-red-300" : "bg-stone-100 text-stone-500 dark:bg-white/[0.05] dark:text-stone-400"}`}>超长 {productionStatus.overflow}</span>
                                            <span className="rounded-full bg-stone-100 px-2.5 py-1 text-stone-600 dark:bg-white/[0.05] dark:text-stone-300">{productionStatus.estimate?.estimate.totalCost !== undefined ? `预计 ¥${productionStatus.estimate?.estimate.totalCost}` : "成本待配置"}</span>
                                            <span className={`rounded-full px-2.5 py-1 ${productionStatus.qcIssues ? "bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300" : "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300"}`}>{activeProject.quality ? `QC ${productionStatus.qcIssues} 问题` : "QC 未检查"}</span>
                                            <span className="rounded-full bg-stone-100 px-2.5 py-1 text-stone-600 dark:bg-white/[0.05] dark:text-stone-300">任务 {productionStatus.runningTasks}</span>
                                            <span className="rounded-full bg-stone-100 px-2.5 py-1 text-stone-500 dark:bg-white/[0.05] dark:text-stone-400">待生成 {productionStatus.queueCount}</span>
                                        </div>
                                    </section>
                                    <VideoFissionDesignPanel
                                        project={activeProject}
                                        designDoc={activeProject.designDoc}
                                        busy={busy}
                                        generatingShotIds={generatingShotIds}
                                        generatingKeyframeShotIds={generatingKeyframeShotIds}
                                        composing={composing}
                                        generationProgress={composeProgress}
                                        timelineMode={activeProject.timelineMode}
                                        onTimelineModeChange={(mode) => { setTimelineMode(activeProject.id, mode); reflowVoiceTimeline(activeProject.id); }}
                                        onDesignChange={(patch) => updateDesign(activeProject.id, patch)}
                                        onShotChange={(shotId, patch) => updateShot(activeProject.id, shotId, patch)}
                                        onGenerateShot={(shotId) => { const shot = activeProject.designDoc?.shots.find((item) => item.id === shotId); if (shot) confirmAndGenerate(activeProject, shot); }}
                                        onGenerateKeyframe={handleGenerateKeyframe}
                                        onGenerateAll={handleGenerateAll}
                                        onCompose={handleCompose}
                                        onDownloadOutput={handleDownloadOutput}
                                    />
                                    {advancedPanel}
                                </div>
                            )}
                        </div>
                    </>
                ) : <div className="flex flex-1 items-center justify-center"><Button type="primary" onClick={handleCreate}>新建视频裂变</Button></div>}
            </div>
            <Drawer
                title="素材与商品"
                placement="right"
                width="min(1100px, 96vw)"
                open={setupOpen}
                onClose={() => setSetupOpen(false)}
                styles={{ body: { padding: 16 } }}
            >
                {setupPanel}
            </Drawer>
            {busy ? <div className="pointer-events-none fixed bottom-4 right-4 z-30 rounded-full border border-black/[0.06] bg-white/90 px-3 py-2 text-[10px] text-stone-500 shadow-lg backdrop-blur dark:border-white/[0.08] dark:bg-stone-900/90 dark:text-stone-400">{analyzing ? analysisLabel : designBusy ? "AI 正在生成设计文档" : composing || renderingAb ? composeProgress?.label || "正在渲染" : "任务处理中"}</div> : null}
        </main>
    );
}




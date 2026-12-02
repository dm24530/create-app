import { useRef, useState } from "react";
import { Button, Input, Select, Slider, Switch, Tabs, Tag } from "antd";
import { Boxes, CheckCircle2, Film, ListChecks, Mic2, RefreshCw, ShieldCheck, Sparkles, Trash2, UploadCloud, WandSparkles } from "lucide-react";

import { builtInVideoFissionTemplates } from "@/lib/video-fission/templates";
import { taskStatusLabel } from "@/lib/video-fission/tasks";
import type {
    VideoFissionAbVariant,
    VideoFissionMaterial,
    VideoFissionProject,
    VideoFissionRenderSettings,
    VideoFissionShot,
    VideoFissionSubtitleStyle,
} from "@/types/video-fission";

const subtitleOptions: Array<{ value: VideoFissionSubtitleStyle; label: string }> = [
    { value: "clean", label: "简洁白字" },
    { value: "bold", label: "粗体白字" },
    { value: "yellow-highlight", label: "黄色高亮" },
    { value: "karaoke", label: "卡拉 OK" },
];

export function VideoFissionAdvancedPanel(props: {
    project: VideoFissionProject;
    materials: VideoFissionMaterial[];
    busy: boolean;
    rendererAvailable: boolean;
    generatingAudioIds: string[];
    rendering: boolean;
    renderingAb: boolean;
    onDuplicateVersion: () => void;
    onSelectVersion: (versionId: string) => void;
    onApplyTemplate: (templateId: string) => void;
    onUpdateAbVariant: (variantId: string, patch: Partial<VideoFissionAbVariant>) => void;
    onCreateAbVersions: () => void;
    onRenderAbVersions: () => void;
    onGenerateShot: (shotId: string) => void;
    onGenerateVoiceover: (shotId: string) => void;
    onGenerateAllVoiceovers: () => void;
    onUploadBgm: (file: File) => void;
    onUploadVoiceReference: (file: File) => void;
    onUpdateVoiceStyle: (patch: Partial<VideoFissionProject["voiceStyle"]>) => void;
    voiceAnalysisBusy: boolean;
    onUpdateAudio: (patch: Partial<VideoFissionProject["audioSettings"]>) => void;
    onUpdateShot: (shotId: string, patch: Partial<VideoFissionShot>) => void;
    onUploadMaterial: (file: File, kind: VideoFissionMaterial["kind"]) => void;
    onImportMaterial: (material: VideoFissionMaterial) => void;
    onRemoveMaterial: (materialId: string) => void;
    onUpdateRender: (patch: Partial<VideoFissionRenderSettings>) => void;
    onUpdateBudget: (patch: Partial<VideoFissionProject["budget"]>) => void;
    onRunQc: () => void;
    onRender: () => void;
    onResumeTask: (taskId: string) => void;
    onClearCompletedTasks: () => void;
}) {
    const [tab, setTab] = useState("versions");
    const [templateId, setTemplateId] = useState("fast-hook");
    const [materialKind, setMaterialKind] = useState<VideoFissionMaterial["kind"]>("product_image");
    const materialInput = useRef<HTMLInputElement>(null);
    const bgmInput = useRef<HTMLInputElement>(null);
    const voiceReferenceInput = useRef<HTMLInputElement>(null);
    const voiceovers = new Map(props.project.voiceovers.map((asset) => [asset.id, asset]));

    return (
        <section className="rounded-2xl border border-black/[0.07] bg-white/75 p-4 dark:border-white/[0.08] dark:bg-white/[0.03]">
            <Tabs
                activeKey={tab}
                onChange={setTab}
                items={[
                    {
                        key: "versions",
                        label: <span className="inline-flex items-center gap-1.5"><Film className="size-3.5" />版本 / A/B</span>,
                        children: (
                            <div className="grid gap-4 xl:grid-cols-2">
                                <div className="rounded-xl border border-black/[0.06] p-3 dark:border-white/[0.07]">
                                    <div className="mb-2 flex items-center justify-between"><div className="text-xs font-semibold">设计版本</div><Button size="small" onClick={props.onDuplicateVersion} disabled={!props.project.designDoc || props.busy}>复制当前版本</Button></div>
                                    <div className="space-y-2">
                                        {props.project.versions.map((version) => (
                                            <button key={version.id} type="button" onClick={() => props.onSelectVersion(version.id)} className={`flex w-full items-center justify-between rounded-lg border px-3 py-2 text-left text-[11px] ${version.id === props.project.activeVersionId ? "border-stone-300 bg-stone-100 dark:border-white/20 dark:bg-white/[0.07]" : "border-black/[0.06] dark:border-white/[0.07]"}`}>
                                                <span className="truncate">{version.name}</span>
                                                <span className="text-[9px] text-stone-400">{version.designDoc.shots.length} 镜</span>
                                            </button>
                                        ))}
                                        {!props.project.versions.length ? <div className="py-6 text-center text-[10px] text-stone-400">尚无保存版本</div> : null}
                                    </div>
                                    <div className="mt-3 flex gap-2">
                                        <Select className="min-w-0 flex-1" value={templateId} onChange={setTemplateId} options={builtInVideoFissionTemplates.map((template) => ({ value: template.id, label: template.name }))} />
                                        <Button size="small" onClick={() => props.onApplyTemplate(templateId)} disabled={!props.project.designDoc || props.busy}>应用模板</Button>
                                    </div>
                                </div>
                                <div className="rounded-xl border border-black/[0.06] p-3 dark:border-white/[0.07]">
                                    <div className="mb-2 flex items-center justify-between"><div className="text-xs font-semibold">A/B 变体</div><div className="flex gap-2"><Button size="small" onClick={props.onCreateAbVersions} disabled={props.busy}>生成版本</Button><Button size="small" type="primary" loading={props.renderingAb} onClick={props.onRenderAbVersions} disabled={props.busy}>批量渲染</Button></div></div>
                                    <div className="space-y-2">
                                        {props.project.abVariants.map((variant) => (
                                            <div key={variant.id} className="rounded-lg border border-black/[0.06] p-2.5 dark:border-white/[0.07]">
                                                <div className="flex items-center gap-2">
                                                    <Switch size="small" checked={variant.enabled} onChange={(enabled) => props.onUpdateAbVariant(variant.id, { enabled })} />
                                                    <Input size="small" value={variant.label} onChange={(event) => props.onUpdateAbVariant(variant.id, { label: event.target.value })} />
                                                    <Select size="small" value={variant.subtitleStyle} options={subtitleOptions} onChange={(subtitleStyle) => props.onUpdateAbVariant(variant.id, { subtitleStyle })} className="w-32" />
                                                </div>
                                                <Input className="mt-2" size="small" value={variant.hookOverride} placeholder="替换首镜钩子；留空沿用原稿" onChange={(event) => props.onUpdateAbVariant(variant.id, { hookOverride: event.target.value })} />
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            </div>
                        ),
                    },
                    {
                        key: "audio",
                        label: <span className="inline-flex items-center gap-1.5"><Mic2 className="size-3.5" />旁白 / BGM</span>,
                        children: (
                            <div className="space-y-3">
                                <div className="rounded-xl border border-black/[0.06] p-3 dark:border-white/[0.07]">
                                    <div className="flex flex-wrap items-center gap-2">
                                        <div className="min-w-0 flex-1"><div className="text-xs font-semibold">本地声线参考</div><div className="mt-0.5 text-[10px] text-stone-400">参考音频只用于本地分析，TTS 结果再经音高、语速和 EQ 后处理</div></div>
                                        <Button size="small" loading={props.voiceAnalysisBusy} icon={<UploadCloud className="size-3.5" />} onClick={() => voiceReferenceInput.current?.click()}>上传参考音</Button>
                                        <input ref={voiceReferenceInput} hidden type="file" accept="audio/*" onChange={(event) => { const file = event.target.files?.[0]; if (file) props.onUploadVoiceReference(file); event.currentTarget.value = ""; }} />
                                        <label className="flex items-center gap-2 text-[10px]">启用 <Switch size="small" checked={props.project.voiceStyle.enabled} onChange={(enabled) => props.onUpdateVoiceStyle({ enabled })} /></label>
                                    </div>
                                    {props.project.voiceReference ? <div className="mt-2 text-[10px] text-stone-500">参考：{props.project.voiceReference.name} · {props.project.voiceStyle.detectedPitchHz ? `${props.project.voiceStyle.detectedPitchHz} Hz` : "未分析"} · 能量 {Math.round((props.project.voiceStyle.detectedEnergy || 0) * 100)}% · 亮度 {Math.round((props.project.voiceStyle.detectedBrightness || 0) * 100)}%</div> : null}
                                    <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                                        <label className="text-[10px] text-stone-500">音高 {props.project.voiceStyle.pitchSemitones > 0 ? "+" : ""}{props.project.voiceStyle.pitchSemitones} 半音<Slider min={-6} max={6} step={0.1} value={props.project.voiceStyle.pitchSemitones} onChange={(pitchSemitones) => props.onUpdateVoiceStyle({ pitchSemitones })} /></label>
                                        <label className="text-[10px] text-stone-500">语速 {props.project.voiceStyle.speedFactor.toFixed(2)}x<Slider min={0.75} max={1.5} step={0.01} value={props.project.voiceStyle.speedFactor} onChange={(speedFactor) => props.onUpdateVoiceStyle({ speedFactor })} /></label>
                                        <label className="text-[10px] text-stone-500">低频 {props.project.voiceStyle.bassDb > 0 ? "+" : ""}{props.project.voiceStyle.bassDb} dB<Slider min={-6} max={6} step={0.1} value={props.project.voiceStyle.bassDb} onChange={(bassDb) => props.onUpdateVoiceStyle({ bassDb })} /></label>
                                        <label className="text-[10px] text-stone-500">高频 {props.project.voiceStyle.trebleDb > 0 ? "+" : ""}{props.project.voiceStyle.trebleDb} dB<Slider min={-6} max={6} step={0.1} value={props.project.voiceStyle.trebleDb} onChange={(trebleDb) => props.onUpdateVoiceStyle({ trebleDb })} /></label>
                                    </div>
                                </div>
                                <div className="flex flex-wrap items-center gap-4 rounded-xl border border-black/[0.06] p-3 text-[11px] dark:border-white/[0.07]">
                                    <label className="flex items-center gap-2">旁白 <Switch size="small" checked={props.project.audioSettings.voiceoverEnabled} onChange={(voiceoverEnabled) => props.onUpdateAudio({ voiceoverEnabled })} /></label>
                                    <label className="flex items-center gap-2">字幕 <Switch size="small" checked={props.project.audioSettings.subtitleEnabled} onChange={(subtitleEnabled) => props.onUpdateAudio({ subtitleEnabled })} /></label>
                                    <Button size="small" icon={<UploadCloud className="size-3.5" />} onClick={() => bgmInput.current?.click()}>上传 BGM</Button>
                                    <input ref={bgmInput} hidden type="file" accept="audio/*" onChange={(event) => { const file = event.target.files?.[0]; if (file) props.onUploadBgm(file); event.currentTarget.value = ""; }} />
                                    <Button size="small" icon={<WandSparkles className="size-3.5" />} onClick={props.onGenerateAllVoiceovers} disabled={props.busy}>生成全部旁白</Button>
                                    <span className="ml-auto flex items-center gap-2">BGM 音量 <Slider className="!w-28" min={0} max={1} step={0.01} value={props.project.audioSettings.bgmVolume} onChange={(bgmVolume) => props.onUpdateAudio({ bgmVolume })} /></span>
                                </div>
                                <div className="space-y-2">
                                    {props.project.designDoc?.shots.map((shot) => {
                                        const voice = shot.voiceoverAssetId ? voiceovers.get(shot.voiceoverAssetId) : undefined;
                                        return (
                                            <div key={shot.id} className="grid gap-2 rounded-xl border border-black/[0.06] p-2.5 md:grid-cols-[50px_minmax(0,1fr)_80px_130px_auto] dark:border-white/[0.07]">
                                                <div className="text-[11px] font-medium">#{shot.index}</div>
                                                <Input size="small" value={shot.voiceover} onChange={(event) => props.onUpdateShot(shot.id, { voiceover: event.target.value })} />
                                                <span className={`self-center text-[10px] ${voice?.durationMs && voice.durationMs / 1000 > shot.duration + 1 / 30 && props.project.timelineMode === "reference-locked" ? "font-medium text-red-500" : "text-stone-400"}`}>{voice?.durationMs ? `${(voice.durationMs / 1000).toFixed(2)}s / ${shot.duration.toFixed(2)}s` : "-"}</span>
                                                <Select size="small" value={shot.subtitleStyle || "bold"} options={subtitleOptions} onChange={(subtitleStyle) => props.onUpdateShot(shot.id, { subtitleStyle })} />
                                                <Button size="small" loading={props.generatingAudioIds.includes(shot.id)} onClick={() => props.onGenerateVoiceover(shot.id)}>{voice ? "重新配音" : "生成旁白"}</Button>
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>
                        ),
                    },
                    {
                        key: "materials",
                        label: <span className="inline-flex items-center gap-1.5"><Boxes className="size-3.5" />素材库</span>,
                        children: (
                            <div className="space-y-3">
                                <div className="flex flex-wrap items-center gap-2">
                                    <Select value={materialKind} onChange={setMaterialKind} options={[{ value: "product_image", label: "商品图" }, { value: "reference_video", label: "参考视频" }, { value: "bgm", label: "BGM" }, { value: "logo", label: "Logo" }]} className="w-32" />
                                    <Button icon={<UploadCloud className="size-3.5" />} onClick={() => materialInput.current?.click()}>加入素材库</Button>
                                    <input ref={materialInput} hidden type="file" accept={materialKind === "product_image" || materialKind === "logo" ? "image/*" : materialKind === "bgm" ? "audio/*" : "video/*"} onChange={(event) => { const file = event.target.files?.[0]; if (file) props.onUploadMaterial(file, materialKind); event.currentTarget.value = ""; }} />
                                </div>
                                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                                    {props.materials.map((material) => (
                                        <div key={material.id} className="flex items-center gap-2 rounded-xl border border-black/[0.06] p-2 dark:border-white/[0.07]">
                                            {material.kind === "product_image" || material.kind === "logo" ? <img src={material.asset.url} className="size-10 rounded-lg object-cover" alt="" /> : <div className="flex size-10 items-center justify-center rounded-lg bg-stone-100 dark:bg-stone-900"><Film className="size-4 text-stone-400" /></div>}
                                            <div className="min-w-0 flex-1"><div className="truncate text-[11px] font-medium">{material.name}</div><div className="text-[9px] text-stone-400">{material.kind}</div></div>
                                            <Button size="small" type="text" onClick={() => props.onImportMaterial(material)}>使用</Button>
                                            <Button size="small" type="text" danger icon={<Trash2 className="size-3" />} onClick={() => props.onRemoveMaterial(material.id)} />
                                        </div>
                                    ))}
                                </div>
                            </div>
                        ),
                    },
                    {
                        key: "quality",
                        label: <span className="inline-flex items-center gap-1.5"><ShieldCheck className="size-3.5" />质检 / 导出</span>,
                        children: (
                            <div className="grid gap-4 xl:grid-cols-2">
                                <div className="rounded-xl border border-black/[0.06] p-3 dark:border-white/[0.07]">
                                    <div className="mb-3 flex items-center justify-between"><div className="text-xs font-semibold">渲染设置</div><Tag color={props.rendererAvailable ? "green" : "orange"}>{props.rendererAvailable ? "FFmpeg MP4" : "浏览器 WebM"}</Tag></div>
                                    <div className="grid grid-cols-2 gap-2 text-[10px]">
                                        <label>画幅<Select className="mt-1 w-full" value={props.project.renderSettings.aspect} options={[{ value: "9:16", label: "9:16 竖屏" }, { value: "1:1", label: "1:1 方形" }, { value: "16:9", label: "16:9 横屏" }]} onChange={(aspect) => props.onUpdateRender({ aspect })} /></label>
                                        <label>分辨率<Select className="mt-1 w-full" value={props.project.renderSettings.resolution} options={[{ value: "720p", label: "720p" }, { value: "1080p", label: "1080p" }]} onChange={(resolution) => props.onUpdateRender({ resolution })} /></label>
                                        <label>帧率<Select className="mt-1 w-full" value={props.project.renderSettings.fps} options={[{ value: 24, label: "24 fps" }, { value: 30, label: "30 fps" }]} onChange={(fps) => props.onUpdateRender({ fps })} /></label>
                                        <label>转场<Select className="mt-1 w-full" value={props.project.renderSettings.transition} options={[{ value: "none", label: "无" }, { value: "fade", label: "淡化" }, { value: "slide-left", label: "左滑" }, { value: "zoom", label: "缩放" }]} onChange={(transition) => props.onUpdateRender({ transition })} /></label>
                                    </div>
                                    <div className="mt-3 flex items-center gap-3 text-[10px]"><label className="flex items-center gap-2">片尾卡 <Switch size="small" checked={props.project.renderSettings.endCardEnabled} onChange={(endCardEnabled) => props.onUpdateRender({ endCardEnabled })} /></label><label className="flex items-center gap-2">AIGC 标识 <Switch size="small" checked={props.project.renderSettings.aigcDisclosure} onChange={(aigcDisclosure) => props.onUpdateRender({ aigcDisclosure })} /></label></div>
                                    <Input className="mt-2" size="small" value={props.project.renderSettings.endCardText} onChange={(event) => props.onUpdateRender({ endCardText: event.target.value })} />
                                    <div className="mt-3 grid grid-cols-2 gap-2 text-[10px]"><label>预算上限<Input size="small" type="number" value={props.project.budget.maxCost} onChange={(event) => props.onUpdateBudget({ maxCost: Number(event.target.value) || 0 })} /></label><label>单镜预估成本<Input size="small" type="number" value={props.project.budget.unitShotCost || 0} onChange={(event) => props.onUpdateBudget({ unitShotCost: Number(event.target.value) || undefined })} /></label></div>
                                    <div className="mt-3 flex gap-2"><Button icon={<ListChecks className="size-3.5" />} onClick={props.onRunQc}>运行质检</Button><Button type="primary" loading={props.rendering} onClick={props.onRender} icon={<Sparkles className="size-3.5" />}>渲染成片</Button></div>
                                </div>
                                <div className="rounded-xl border border-black/[0.06] p-3 dark:border-white/[0.07]">
                                    <div className="text-xs font-semibold">质检结果</div>
                                    <div className="mt-2 space-y-1.5">
                                        {props.project.quality ? props.project.quality.issues.map((issue, index) => <div key={`${issue.code}-${index}`} className={`flex items-center gap-2 rounded-lg px-2.5 py-2 text-[10px] ${issue.severity === "error" ? "bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-300" : "bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300"}`}><span className="min-w-0 flex-1">{issue.message}</span>{issue.action === "regenerate-shot" && issue.shotId ? <Button size="small" onClick={() => props.onGenerateShot(issue.shotId!)}>重做此镜</Button> : null}{issue.action === "generate-audio" && issue.shotId ? <Button size="small" onClick={() => props.onGenerateVoiceover(issue.shotId!)}>生成旁白</Button> : null}</div>) : <div className="py-8 text-center text-[10px] text-stone-400">尚未运行质检</div>}
                                        {props.project.quality?.status === "pass" ? <div className="flex items-center gap-2 rounded-lg bg-emerald-50 px-2.5 py-2 text-[10px] text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300"><CheckCircle2 className="size-3.5" />全部检查通过</div> : null}
                                    </div>
                                </div>
                            </div>
                        ),
                    },
                    {
                        key: "tasks",
                        label: <span className="inline-flex items-center gap-1.5"><RefreshCw className="size-3.5" />任务中心</span>,
                        children: (
                            <div className="space-y-2">
                                <div className="flex justify-end"><Button size="small" onClick={props.onClearCompletedTasks}>清理已完成</Button></div>
                                {props.project.tasks.map((task) => (
                                    <div key={task.id} className="flex items-center gap-2 rounded-xl border border-black/[0.06] px-3 py-2 text-[10px] dark:border-white/[0.07]">
                                        <span className="font-medium">{task.type}</span><span>{task.shotId || task.versionId || "-"}</span><Tag color={task.status === "completed" ? "green" : task.status === "failed" ? "red" : "blue"}>{taskStatusLabel(task.status)}</Tag><span className="truncate text-stone-400">{task.error || task.model}</span>
                                        {(task.status === "queued" || task.status === "running") ? <Button size="small" className="ml-auto" onClick={() => props.onResumeTask(task.id)}>恢复</Button> : null}
                                    </div>
                                ))}
                                {!props.project.tasks.length ? <div className="py-8 text-center text-[10px] text-stone-400">暂无任务记录</div> : null}
                            </div>
                        ),
                    },
                ]}
            />
        </section>
    );
}







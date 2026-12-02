import { useEffect, useMemo, useState } from "react";
import { Button, Input, Select, Tooltip } from "antd";
import { ArrowRight, Download, Film, Loader2, LockKeyhole, LockKeyholeOpen, Play, Sparkles, WandSparkles } from "lucide-react";

import { cn } from "@/lib/utils";
import { formatClock, roleLabels } from "@/lib/video-fission/plan";
import type {
    VideoFissionDesignDoc,
    VideoFissionDesignPatch,
    VideoFissionProject,
    VideoFissionShot,
    VideoFissionShotPatch,
    VideoFissionShotRole,
} from "@/types/video-fission";

const roleOptions = (Object.keys(roleLabels) as VideoFissionShotRole[]).map((value) => ({ value, label: roleLabels[value] }));
const statusLabels: Record<VideoFissionShot["status"], string> = {
    draft: "待生成",
    queued: "排队中",
    generating: "生成中",
    ready: "已完成",
    failed: "失败",
};

export function VideoFissionDesignPanel(props: {
    project: VideoFissionProject;
    designDoc: VideoFissionDesignDoc;
    busy: boolean;
    generatingShotIds: string[];
    generatingKeyframeShotIds: string[];
    composing: boolean;
    generationProgress?: { percent: number; label: string };
    onDesignChange: (patch: VideoFissionDesignPatch) => void;
    onShotChange: (shotId: string, patch: VideoFissionShotPatch) => void;
    onGenerateShot: (shotId: string) => void;
    onGenerateKeyframe: (shotId: string) => void;
    timelineMode: VideoFissionProject["timelineMode"];
    onTimelineModeChange: (mode: VideoFissionProject["timelineMode"]) => void;
    onGenerateAll: () => void;
    onCompose: () => void;
    onDownloadOutput: () => void;
}) {
    const [selectedShotId, setSelectedShotId] = useState(props.designDoc.shots[0]?.id || "");
    const shots = props.designDoc.shots;
    const selectedShot = shots.find((shot) => shot.id === selectedShotId) || shots[0];
    const frameAssets = useMemo(() => new Map(props.project.frames.map((asset) => [asset.id, asset])), [props.project.frames]);
    const generatedAssets = useMemo(() => new Map(props.project.generatedVideos.map((asset) => [asset.id, asset])), [props.project.generatedVideos]);
    const keyframeAssets = useMemo(() => new Map(props.project.keyframes.map((asset) => [asset.id, asset])), [props.project.keyframes]);
    const selectedFrame = selectedShot?.frameAssetId ? frameAssets.get(selectedShot.frameAssetId) : undefined;
    const selectedVideo = selectedShot?.generatedAssetId ? generatedAssets.get(selectedShot.generatedAssetId) : undefined;
    const selectedKeyframe = selectedShot?.keyframeAssetId ? keyframeAssets.get(selectedShot.keyframeAssetId) : undefined;
    const generatingKeyframe = selectedShot ? props.generatingKeyframeShotIds.includes(selectedShot.id) : false;
    const generating = selectedShot ? props.generatingShotIds.includes(selectedShot.id) : false;
    const readyCount = shots.filter((shot) => shot.status === "ready").length;
    const lockedCount = shots.filter((shot) => shot.locked).length;

    useEffect(() => {
        if (!shots.some((shot) => shot.id === selectedShotId)) setSelectedShotId(shots[0]?.id || "");
    }, [selectedShotId, shots]);

    return (
        <div className="space-y-4">
            <section className="rounded-2xl border border-black/[0.07] bg-white/75 p-4 dark:border-white/[0.08] dark:bg-white/[0.03]">
                <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_240px]">
                    <div>
                        <div className="flex flex-wrap items-center gap-2">
                            <span className="rounded-full bg-stone-100 px-2 py-1 text-[10px] font-medium text-stone-600 dark:bg-white/[0.05] dark:text-stone-300">设计文档 v{props.designDoc.revision}</span>
                            <span className="text-[10px] text-stone-400 dark:text-stone-500">{shots.length} 镜 · {readyCount} 镜已生成 · {lockedCount} 镜已锁定</span>
                        </div>
                        <Input
                            key={`${props.designDoc.id}-title-${props.designDoc.revision}`}
                            defaultValue={props.designDoc.title}
                            variant="borderless"
                            onBlur={(event) => props.onDesignChange({ title: event.target.value })}
                            className="mt-2 !px-0 !text-xl !font-semibold !tracking-[-0.03em]"
                        />
                        <Input.TextArea
                            key={`${props.designDoc.id}-summary-${props.designDoc.revision}`}
                            defaultValue={props.designDoc.summary}
                            autoSize={{ minRows: 2, maxRows: 4 }}
                            onBlur={(event) => props.onDesignChange({ summary: event.target.value })}
                            className="mt-1 !text-[12px] !leading-5"
                        />
                    </div>
                    <div className="grid grid-cols-2 gap-2 text-[11px]">
                        <div className="rounded-xl border border-black/[0.06] bg-stone-50/70 p-3 dark:border-white/[0.07] dark:bg-white/[0.02]">
                            <div className="text-stone-400 dark:text-stone-500">视觉风格</div>
                            <Input.TextArea key={`${props.designDoc.id}-visual`} defaultValue={props.designDoc.visualStyle} autoSize={{ minRows: 2, maxRows: 4 }} variant="borderless" onBlur={(event) => props.onDesignChange({ visualStyle: event.target.value })} className="mt-1 !p-0 !text-[11px]" />
                        </div>
                        <div className="rounded-xl border border-black/[0.06] bg-stone-50/70 p-3 dark:border-white/[0.07] dark:bg-white/[0.02]">
                            <div className="text-stone-400 dark:text-stone-500">口播风格</div>
                            <Input.TextArea key={`${props.designDoc.id}-voice`} defaultValue={props.designDoc.voiceoverStyle} autoSize={{ minRows: 2, maxRows: 4 }} variant="borderless" onBlur={(event) => props.onDesignChange({ voiceoverStyle: event.target.value })} className="mt-1 !p-0 !text-[11px]" />
                        </div>
                    </div>
                </div>
            </section>

            <section className="rounded-2xl border border-black/[0.07] bg-white/75 p-4 dark:border-white/[0.08] dark:bg-white/[0.03]">
                <div className="mb-3 flex items-center justify-between gap-3">
                    <div>
                        <div className="flex items-center gap-2 text-sm font-semibold text-stone-900 dark:text-stone-100"><Film className="size-4 text-stone-400" />镜头时间线</div>
                        <div className="mt-0.5 text-[10px] text-stone-400 dark:text-stone-500">切点来自原片，文案和画面提示词可逐镜修改</div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                        <Select
                            size="small"
                            value={props.timelineMode}
                            onChange={props.onTimelineModeChange}
                            className="w-36"
                            options={[{ value: "reference-locked", label: "锁定原片切点" }, { value: "voice-driven", label: "旁白驱动镜头" }]}
                        />
                        <Button onClick={props.onCompose} loading={props.composing} disabled={!shots.length || props.busy} icon={<Sparkles className="size-3.5" />}>合成粗剪</Button>
                        <Button type="primary" onClick={props.onGenerateAll} disabled={!shots.length || props.busy} icon={<WandSparkles className="size-3.5" />}>生成全部镜头</Button>
                    </div>
                </div>
                <div className="flex gap-2 overflow-x-auto pb-2">
                    {shots.map((shot) => {
                        const frame = shot.frameAssetId ? frameAssets.get(shot.frameAssetId) : undefined;
                        const generated = shot.generatedAssetId ? generatedAssets.get(shot.generatedAssetId) : undefined;
                        const active = shot.id === selectedShot?.id;
                        return (
                            <button
                                key={shot.id}
                                type="button"
                                onClick={() => setSelectedShotId(shot.id)}
                                className={cn(
                                    "group relative w-[168px] shrink-0 overflow-hidden rounded-xl border text-left transition",
                                    active ? "border-stone-400 ring-2 ring-stone-400/15 dark:border-white/35" : "border-black/[0.07] hover:border-stone-300 dark:hover:border-white/20 dark:border-white/[0.08]",
                                )}
                            >
                                <div className="relative aspect-video bg-stone-100 dark:bg-stone-900">
                                    {frame ? <img src={frame.url} alt="" className="size-full object-cover" /> : null}
                                    <span className="absolute left-1.5 top-1.5 rounded-md bg-black/65 px-1.5 py-0.5 text-[9px] font-medium text-white">{String(shot.index).padStart(2, "0")}</span>
                                    <span className="absolute bottom-1.5 left-1.5 rounded-md bg-black/65 px-1.5 py-0.5 text-[9px] text-white">{formatClock(shot.start)}–{formatClock(shot.start + shot.duration)}</span>
                                    {shot.locked ? <span className="absolute right-1.5 top-1.5 rounded-md bg-amber-500 p-1 text-white"><LockKeyhole className="size-3" /></span> : null}
                                    {generated ? <span className="absolute bottom-1.5 right-1.5 flex items-center gap-1 rounded-md bg-emerald-600 px-1.5 py-0.5 text-[9px] text-white"><Play className="size-2.5 fill-current" />已生成</span> : null}
                                </div>
                                <div className="p-2.5">
                                    <div className="flex items-center justify-between gap-2">
                                        <span className="text-[11px] font-medium text-stone-700 dark:text-stone-200">{roleLabels[shot.role]}</span>
                                        <span className={cn("text-[9px]", shot.status === "failed" ? "text-red-500" : shot.status === "ready" ? "text-emerald-600" : "text-stone-400")}>{statusLabels[shot.status]}</span>
                                    </div>
                                    <div className="mt-1 line-clamp-2 min-h-8 text-[10px] leading-4 text-stone-500 dark:text-stone-400">{shot.onScreenText || shot.description}</div>
                                </div>
                            </button>
                        );
                    })}
                </div>
            </section>

            {selectedShot ? (
                <section className="overflow-hidden rounded-2xl border border-black/[0.07] bg-white/75 dark:border-white/[0.08] dark:bg-white/[0.03]">
                    <div className="grid gap-0 xl:grid-cols-[minmax(0,1fr)_380px]">
                        <div className="grid gap-2 border-b border-black/[0.06] bg-stone-950 p-3 sm:grid-cols-2 xl:border-b-0 xl:border-r dark:border-white/[0.08]">
                            <figure className="min-w-0">
                                <figcaption className="mb-2 flex items-center justify-between px-1 text-[10px] text-stone-400"><span>源镜头 · 参考帧</span><span>{formatClock(selectedShot.start)}</span></figcaption>
                                <div className="flex aspect-[9/12] items-center justify-center overflow-hidden rounded-xl bg-black">
                                    {selectedFrame ? <img src={selectedFrame.url} alt="参考帧" className="size-full object-contain" /> : <span className="text-[11px] text-stone-600">暂无参考帧</span>}
                                </div>
                            </figure>
                            <figure className="min-w-0">
                                <figcaption className="mb-2 flex items-center justify-between px-1 text-[10px] text-stone-400"><span>本版画面 · 商品替换</span><span>{statusLabels[selectedShot.status]}</span></figcaption>
                                <div className="flex aspect-[9/12] items-center justify-center overflow-hidden rounded-xl bg-black">
                                    {selectedVideo ? <video key={selectedVideo.id} src={selectedVideo.url} controls playsInline className="size-full object-contain" /> : (
                                        <div className="relative size-full">
                                            {selectedKeyframe ? <img src={selectedKeyframe.url} alt="关键帧" className="size-full object-contain" /> : props.project.productImages[0] ? <img src={props.project.productImages[0].url} alt="商品" className="size-full object-contain opacity-70" /> : null}
                                            <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/35 text-center text-white">
                                                {generating ? <Loader2 className="mb-2 size-5 animate-spin" /> : <WandSparkles className="mb-2 size-5" />}
                                                <span className="text-[11px]">{generating ? "正在生成此镜" : "等待生成"}</span>
                                            </div>
                                        </div>
                                    )}
                                </div>
                            </figure>
                        </div>

                        <div className="p-4">
                            <div className="flex items-start justify-between gap-3">
                                <div>
                                    <div className="text-sm font-semibold text-stone-900 dark:text-stone-100">第 {selectedShot.index} 镜</div>
                                    <div className="mt-0.5 text-[10px] text-stone-400">入点 {formatClock(selectedShot.start)} · 时长 {selectedShot.duration.toFixed(1)}s</div>
                                </div>
                                <Tooltip title={selectedShot.locked ? "解锁后可以修改和重新生成" : "锁定后不会批量重做"}>
                                    <Button
                                        size="small"
                                        icon={selectedShot.locked ? <LockKeyhole className="size-3.5" /> : <LockKeyholeOpen className="size-3.5" />}
                                        onClick={() => props.onShotChange(selectedShot.id, { locked: !selectedShot.locked })}
                                    >
                                        {selectedShot.locked ? "解锁" : "锁定"}
                                    </Button>
                                </Tooltip>
                            </div>

                            <fieldset disabled={selectedShot.locked} className="mt-3 space-y-3 disabled:opacity-60">
                                <label className="block text-[10px] text-stone-500 dark:text-stone-400">
                                    镜头作用
                                    <Select className="mt-1 w-full" value={selectedShot.role} options={roleOptions} onChange={(role) => props.onShotChange(selectedShot.id, { role })} />
                                </label>
                                <label className="block text-[10px] text-stone-500 dark:text-stone-400">
                                    画面描述
                                    <Input.TextArea key={`${selectedShot.id}-desc-${selectedShot.description}`} defaultValue={selectedShot.description} autoSize={{ minRows: 3, maxRows: 6 }} onBlur={(event) => props.onShotChange(selectedShot.id, { description: event.target.value })} className="mt-1" />
                                </label>
                                <label className="block text-[10px] text-stone-500 dark:text-stone-400">
                                    旁白
                                    <Input.TextArea key={`${selectedShot.id}-voice-${selectedShot.voiceover}`} defaultValue={selectedShot.voiceover} autoSize={{ minRows: 2, maxRows: 4 }} onBlur={(event) => props.onShotChange(selectedShot.id, { voiceover: event.target.value })} className="mt-1" />
                                </label>
                                <label className="block text-[10px] text-stone-500 dark:text-stone-400">
                                    屏幕文案
                                    <Input key={`${selectedShot.id}-text-${selectedShot.onScreenText}`} defaultValue={selectedShot.onScreenText} onBlur={(event) => props.onShotChange(selectedShot.id, { onScreenText: event.target.value })} className="mt-1" />
                                </label>
                                <label className="block text-[10px] text-stone-500 dark:text-stone-400">
                                    生成提示词
                                    <Input.TextArea key={`${selectedShot.id}-prompt-${selectedShot.prompt}`} defaultValue={selectedShot.prompt} autoSize={{ minRows: 4, maxRows: 8 }} onBlur={(event) => props.onShotChange(selectedShot.id, { prompt: event.target.value })} className="mt-1" />
                                </label>
                            </fieldset>
                            {selectedShot.error ? <div className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-[10px] leading-4 text-red-700 dark:bg-red-500/10 dark:text-red-300">{selectedShot.error}</div> : null}
                            <div className="mt-3 grid grid-cols-2 gap-2">
                                <Button
                                    className="h-9 rounded-xl"
                                    icon={generatingKeyframe ? <Loader2 className="size-3.5 animate-spin" /> : <Sparkles className="size-3.5" />}
                                    loading={generatingKeyframe}
                                    disabled={selectedShot.locked || props.busy}
                                    onClick={() => props.onGenerateKeyframe(selectedShot.id)}
                                >
                                    {selectedKeyframe ? "重做关键帧" : "生成关键帧"}
                                </Button>
                                <Button
                                    type="primary"
                                    className="h-9 rounded-xl"
                                    icon={generating ? <Loader2 className="size-3.5 animate-spin" /> : <WandSparkles className="size-3.5" />}
                                    loading={generating}
                                    disabled={selectedShot.locked || props.busy}
                                    onClick={() => props.onGenerateShot(selectedShot.id)}
                                >
                                    {selectedVideo ? "重做此镜" : "生成此镜"}
                                </Button>
                            </div>
                        </div>
                    </div>
                </section>
            ) : null}

            <section className="rounded-2xl border border-black/[0.07] bg-white/75 px-4 py-3 dark:border-white/[0.08] dark:bg-white/[0.03]">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0">
                        <div className="flex items-center gap-2 text-sm font-semibold text-stone-900 dark:text-stone-100"><Sparkles className="size-4 text-stone-400" />成片输出</div>
                        <div className="mt-0.5 text-[10px] text-stone-400 dark:text-stone-500">
                            {props.composing && props.generationProgress ? props.generationProgress.label : props.project.outputVideo ? "粗剪已生成，可预览或下载" : "未生成镜头会回退使用参考片对应片段"}
                        </div>
                    </div>
                    <div className="flex items-center gap-2">
                        {props.project.outputVideo ? <Button icon={<Download className="size-3.5" />} onClick={props.onDownloadOutput}>下载成片</Button> : null}
                        <Button type="primary" icon={props.composing ? <Loader2 className="size-3.5 animate-spin" /> : <ArrowRight className="size-3.5" />} loading={props.composing} disabled={props.busy} onClick={props.onCompose}>生成粗剪成片</Button>
                    </div>
                </div>
                {props.project.outputVideo ? (
                    <video key={props.project.outputVideo.id} src={props.project.outputVideo.url} controls playsInline className="mt-3 max-h-[360px] w-full rounded-xl bg-black" />
                ) : null}
            </section>
        </div>
    );
}





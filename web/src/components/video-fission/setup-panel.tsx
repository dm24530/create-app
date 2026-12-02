import { useRef } from "react";
import { Button, Input, Progress, Select } from "antd";
import { Film, ImagePlus, Loader2, ScanLine, Sparkles, UploadCloud, WandSparkles, X } from "lucide-react";

import { formatClock, splitFacts } from "@/lib/video-fission/plan";
import type { VideoFissionBrief, VideoFissionProject } from "@/types/video-fission";

export function VideoFissionSetupPanel(props: {
    project: VideoFissionProject;
    busy: boolean;
    analyzing: boolean;
    designBusy: boolean;
    progress: number;
    progressLabel: string;
    textModelOptions: Array<{ value: string; label: string }>;
    videoModelOptions: Array<{ value: string; label: string }>;
    imageModelOptions: Array<{ value: string; label: string }>;
    audioModelOptions: Array<{ value: string; label: string }>;
    onBriefChange: (patch: Partial<VideoFissionBrief>) => void;
    onSourceFile: (file: File) => void;
    onProductFiles: (files: File[]) => void;
    onRemoveProduct: (assetId: string) => void;
    onAnalyze: () => void;
    onGenerateDesign: () => void;
    onModelChange: (patch: { textModel?: string; imageModel?: string; videoModel?: string; audioModel?: string }) => void;
}) {
    const { project } = props;
    const sourceInput = useRef<HTMLInputElement>(null);
    const productInput = useRef<HTMLInputElement>(null);
    const sellingPoints = project.brief.sellingPoints.join("\n");

    return (
        <div className="grid gap-4 xl:grid-cols-[minmax(0,1.05fr)_minmax(380px,0.95fr)]">
            <section className="overflow-hidden rounded-2xl border border-black/[0.07] bg-white/70 dark:border-white/[0.08] dark:bg-white/[0.03]">
                <div className="flex items-center justify-between border-b border-black/[0.06] px-4 py-3 dark:border-white/[0.07]">
                    <div>
                        <div className="flex items-center gap-2 text-sm font-semibold text-stone-900 dark:text-stone-100"><Film className="size-4 text-stone-400" />参考视频</div>
                        <div className="mt-0.5 text-[10px] text-stone-400 dark:text-stone-500">先拆镜头，再按原节奏改造成当前商品</div>
                    </div>
                    <Button size="small" icon={<UploadCloud className="size-3.5" />} onClick={() => sourceInput.current?.click()}>
                        {project.sourceVideo ? "替换" : "上传"}
                    </Button>
                    <input
                        ref={sourceInput}
                        type="file"
                        accept="video/mp4,video/webm,video/quicktime,video/*"
                        className="hidden"
                        onChange={(event) => {
                            const file = event.target.files?.[0];
                            if (file) props.onSourceFile(file);
                            event.currentTarget.value = "";
                        }}
                    />
                </div>
                {project.sourceVideo ? (
                    <div className="p-4">
                        <div className="overflow-hidden rounded-xl bg-stone-950">
                            <video src={project.sourceVideo.url} controls playsInline className="mx-auto max-h-[360px] min-h-[260px] w-full bg-stone-950 object-contain" />
                        </div>
                        <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px] text-stone-500 dark:text-stone-400">
                            <span className="max-w-[260px] truncate font-medium text-stone-700 dark:text-stone-200">{project.sourceVideo.name}</span>
                            <span>·</span>
                            <span>{project.sourceVideo.durationMs ? formatClock(project.sourceVideo.durationMs / 1000) : "时长未知"}</span>
                            <span>·</span>
                            <span>{project.sourceVideo.width}×{project.sourceVideo.height}</span>
                        </div>
                        {project.analysis ? (
                            <div className="mt-3 rounded-xl border border-emerald-200/70 bg-emerald-50 px-3 py-2 text-[11px] leading-5 text-emerald-800 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-300">
                                {project.analysis.summary}
                            </div>
                        ) : null}
                    </div>
                ) : (
                    <button
                        type="button"
                        onClick={() => sourceInput.current?.click()}
                        className="m-4 flex min-h-[330px] w-[calc(100%-2rem)] flex-col items-center justify-center rounded-xl border border-dashed border-black/[0.12] bg-stone-50/60 text-stone-400 transition hover:border-stone-300 hover:bg-stone-50/60 hover:text-stone-400 dark:border-white/[0.1] dark:bg-white/[0.015] dark:text-stone-500 dark:hover:border-white/20 dark:hover:bg-white/[0.03]"
                    >
                        <UploadCloud className="mb-3 size-9" />
                        <span className="text-sm font-medium">拖入或上传一条商品参考视频</span>
                        <span className="mt-1.5 text-[11px]">建议 15–45 秒、竖屏、镜头切点清晰</span>
                    </button>
                )}
                {props.analyzing ? (
                    <div className="border-t border-black/[0.06] px-4 py-3 dark:border-white/[0.07]">
                        <div className="mb-1.5 flex items-center justify-between text-[11px] text-stone-500 dark:text-stone-400">
                            <span className="inline-flex items-center gap-1.5"><Loader2 className="size-3 animate-spin" />{props.progressLabel}</span>
                            <span>{props.progress}%</span>
                        </div>
                        <Progress percent={props.progress} showInfo={false} size="small" strokeColor="#f97316" />
                    </div>
                ) : (
                    <div className="flex items-center justify-between gap-3 border-t border-black/[0.06] px-4 py-3 dark:border-white/[0.07]">
                        <span className="text-[10px] leading-4 text-stone-400 dark:text-stone-500">本地抽帧与切点检测，不上传整段视频</span>
                        <Button icon={<ScanLine className="size-3.5" />} disabled={!project.sourceVideo || props.busy} loading={props.analyzing} onClick={props.onAnalyze}>
                            分析参考片
                        </Button>
                    </div>
                )}
            </section>

            <section className="rounded-2xl border border-black/[0.07] bg-white/70 p-4 dark:border-white/[0.08] dark:bg-white/[0.03]">
                <div className="flex items-start justify-between gap-3">
                    <div>
                        <div className="flex items-center gap-2 text-sm font-semibold text-stone-900 dark:text-stone-100"><ImagePlus className="size-4 text-stone-400" />商品资料</div>
                        <div className="mt-0.5 text-[10px] text-stone-400 dark:text-stone-500">商品图锁定外观，文字用于生成新脚本和设计文档</div>
                    </div>
                    <Button size="small" icon={<ImagePlus className="size-3.5" />} onClick={() => productInput.current?.click()}>添加图片</Button>
                    <input
                        ref={productInput}
                        type="file"
                        accept="image/*"
                        multiple
                        className="hidden"
                        onChange={(event) => {
                            props.onProductFiles(Array.from(event.target.files || []));
                            event.currentTarget.value = "";
                        }}
                    />
                </div>

                <div className="mt-3 grid grid-cols-4 gap-2">
                    {project.productImages.map((asset) => (
                        <div key={asset.id} className="group relative aspect-square overflow-hidden rounded-xl border border-black/[0.06] bg-stone-100 dark:border-white/[0.08] dark:bg-stone-900">
                            <img src={asset.url} alt={asset.name} className="size-full object-cover" />
                            <button
                                type="button"
                                onClick={() => props.onRemoveProduct(asset.id)}
                                className="absolute right-1 top-1 flex size-5 items-center justify-center rounded-full bg-black/60 text-white opacity-0 transition group-hover:opacity-100"
                                aria-label="移除商品图"
                            >
                                <X className="size-3" />
                            </button>
                        </div>
                    ))}
                    {!project.productImages.length ? (
                        <button
                            type="button"
                            onClick={() => productInput.current?.click()}
                            className="col-span-4 flex h-24 items-center justify-center gap-2 rounded-xl border border-dashed border-black/[0.12] text-[11px] text-stone-400 hover:border-stone-300 hover:text-stone-400 dark:border-white/[0.1] dark:text-stone-500"
                        >
                            <ImagePlus className="size-4" />上传 1–5 张商品图
                        </button>
                    ) : null}
                </div>

                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                    <label className="text-[11px] text-stone-500 dark:text-stone-400">
                        商品名称
                        <Input key={`${project.id}-name`} defaultValue={project.brief.productName} placeholder="例如：便携榨汁杯" onBlur={(event) => props.onBriefChange({ productName: event.target.value })} className="mt-1" />
                    </label>
                    <label className="text-[11px] text-stone-500 dark:text-stone-400">
                        目标人群
                        <Input key={`${project.id}-audience`} defaultValue={project.brief.targetAudience} placeholder="例如：通勤上班族" onBlur={(event) => props.onBriefChange({ targetAudience: event.target.value })} className="mt-1" />
                    </label>
                </div>
                <label className="mt-3 block text-[11px] text-stone-500 dark:text-stone-400">
                    商品描述 / 卖点
                    <Input.TextArea key={`${project.id}-desc`} defaultValue={project.brief.description} autoSize={{ minRows: 2, maxRows: 4 }} placeholder="描述商品是什么、有什么差异点；不要填写未经确认的参数" onBlur={(event) => props.onBriefChange({ description: event.target.value })} className="mt-1" />
                </label>
                <label className="mt-3 block text-[11px] text-stone-500 dark:text-stone-400">
                    售卖点（每行一个）
                    <Input.TextArea key={`${project.id}-facts`} defaultValue={sellingPoints} autoSize={{ minRows: 2, maxRows: 4 }} placeholder={"一杯鲜榨\n可拆洗\n适合通勤"} onBlur={(event) => props.onBriefChange({ sellingPoints: splitFacts(event.target.value) })} className="mt-1" />
                </label>
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                    <label className="text-[11px] text-stone-500 dark:text-stone-400">
                        发布平台
                        <Input key={`${project.id}-platform`} defaultValue={project.brief.platform} onBlur={(event) => props.onBriefChange({ platform: event.target.value })} className="mt-1" />
                    </label>
                    <label className="text-[11px] text-stone-500 dark:text-stone-400">
                        语气风格
                        <Input key={`${project.id}-tone`} defaultValue={project.brief.tone} onBlur={(event) => props.onBriefChange({ tone: event.target.value })} className="mt-1" />
                    </label>
                </div>
                <label className="mt-3 block text-[11px] text-stone-500 dark:text-stone-400">
                    额外要求
                    <Input.TextArea key={`${project.id}-extra`} defaultValue={project.brief.extraRequirements} autoSize={{ minRows: 1, maxRows: 3 }} placeholder="例如：不要口播、保留原片快切、结尾加收藏引导" onBlur={(event) => props.onBriefChange({ extraRequirements: event.target.value })} className="mt-1" />
                </label>

                <div className="mt-4 grid gap-2 sm:grid-cols-2">
                    <label className="text-[11px] text-stone-500 dark:text-stone-400">
                        文本模型
                        <Select
                            className="mt-1 w-full"
                            value={project.textModel || undefined}
                            placeholder="使用后台默认文本模型"
                            options={props.textModelOptions}
                            onChange={(value) => props.onModelChange({ textModel: value })}
                            showSearch
                            optionFilterProp="label"
                        />
                    </label>
                    <label className="text-[11px] text-stone-500 dark:text-stone-400">
                        视频模型
                        <Select
                            className="mt-1 w-full"
                            value={project.videoModel || undefined}
                            placeholder="使用后台默认视频模型"
                            options={props.videoModelOptions}
                            onChange={(value) => props.onModelChange({ videoModel: value })}
                            showSearch
                            optionFilterProp="label"
                        />
                    </label>
                    <label className="text-[11px] text-stone-500 dark:text-stone-400">
                        关键帧生图模型
                        <Select
                            className="mt-1 w-full"
                            value={project.imageModel || undefined}
                            placeholder="使用后台默认生图模型"
                            options={props.imageModelOptions}
                            onChange={(value) => props.onModelChange({ imageModel: value })}
                            showSearch
                            optionFilterProp="label"
                        />
                    </label>
                    <label className="text-[11px] text-stone-500 dark:text-stone-400">
                        旁白音频模型
                        <Select
                            className="mt-1 w-full"
                            value={project.audioModel || undefined}
                            placeholder="使用后台默认音频模型"
                            options={props.audioModelOptions}
                            onChange={(value) => props.onModelChange({ audioModel: value })}
                            showSearch
                            optionFilterProp="label"
                        />
                    </label>
                </div>

                <Button
                    type="primary"
                    block
                    className="mt-4 h-10 rounded-xl"
                    icon={props.designBusy ? <Loader2 className="size-4 animate-spin" /> : <WandSparkles className="size-4" />}
                    loading={props.designBusy}
                    disabled={!project.sourceVideo || !project.analysis || !project.productImages.length || props.busy}
                    onClick={props.onGenerateDesign}
                >
                    生成裂变设计文档
                </Button>
                {!project.analysis ? <div className="mt-2 text-center text-[10px] text-stone-400 dark:text-stone-500">先分析参考片，系统会锁定镜头节奏</div> : null}
            </section>
        </div>
    );
}



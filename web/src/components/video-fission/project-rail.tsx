import { Button, Tooltip } from "antd";
import { Clapperboard, Plus, Trash2 } from "lucide-react";

import { cn } from "@/lib/utils";
import type { VideoFissionProject } from "@/types/video-fission";

const stageLabels: Record<VideoFissionProject["stage"], string> = {
    setup: "待分析",
    analyzed: "已拆镜",
    design_ready: "设计稿",
    generating: "生成中",
    ready: "已成片",
    failed: "需处理",
};

export function VideoFissionProjectRail(props: {
    projects: VideoFissionProject[];
    activeProjectId?: string;
    onSelect: (projectId: string) => void;
    onCreate: () => void;
    onDelete: (projectId: string) => void;
}) {
    return (
        <aside className="flex h-full w-[244px] shrink-0 flex-col border-r border-black/[0.06] bg-stone-50/70 dark:border-white/[0.07] dark:bg-stone-950/40">
            <div className="flex h-20 items-center gap-2.5 border-b border-black/[0.06] px-4 dark:border-white/[0.07]">
                <span className="flex size-12 shrink-0 items-center justify-center rounded-full bg-stone-900 text-white dark:bg-white dark:text-stone-900">
                    <Clapperboard className="size-5" />
                </span>
                <div className="min-w-0">
                    <div className="text-[9px] font-medium uppercase tracking-[0.16em] text-stone-400 dark:text-stone-500">Create</div>
                    <div className="truncate text-[15px] font-semibold tracking-[-0.03em] text-stone-900 dark:text-stone-100">视频裂变工作台</div>
                    <div className="text-[10px] text-stone-400 dark:text-stone-500">结构复刻 · 商品替换</div>
                </div>
            </div>
            <div className="flex-1 overflow-y-auto p-3">
                <Button type="primary" icon={<Plus className="size-3.5" />} onClick={props.onCreate} className="mb-4 h-9 w-full rounded-lg shadow-none">
                    新建裂变
                </Button>
                <div className="space-y-1.5">
                    {props.projects.length ? props.projects.map((project) => {
                        const active = project.id === props.activeProjectId;
                        return (
                            <div
                                key={project.id}
                                role="button"
                                tabIndex={0}
                                onClick={() => props.onSelect(project.id)}
                                onKeyDown={(event) => {
                                    if (event.key === "Enter" || event.key === " ") props.onSelect(project.id);
                                }}
                                className={cn(
                                    "group flex w-full cursor-pointer items-start gap-2.5 rounded-lg border px-2.5 py-2.5 text-left transition",
                                    active
                                        ? "border-black/[0.08] bg-white text-stone-900 dark:border-white/[0.09] dark:bg-white/[0.06] dark:text-stone-100"
                                        : "border-transparent text-stone-600 hover:border-black/[0.05] hover:bg-white dark:text-stone-400 dark:hover:border-white/[0.06] dark:hover:bg-white/[0.04]",
                                )}
                            >
                                <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", project.stage === "ready" ? "bg-emerald-500" : project.stage === "failed" ? "bg-red-500" : "bg-stone-300 dark:bg-stone-700")} />
                                <span className="min-w-0 flex-1">
                                    <span className="block truncate text-[13px] font-medium">{project.name}</span>
                                    <span className="mt-0.5 block truncate text-[10px] text-stone-400 dark:text-stone-500">
                                        {project.brief.productName || stageLabels[project.stage]}
                                    </span>
                                </span>
                                <Tooltip title="删除项目">
                                    <Button
                                        type="text"
                                        size="small"
                                        danger
                                        icon={<Trash2 className="size-3.5" />}
                                        className="size-7 shrink-0 opacity-0 transition group-hover:opacity-100"
                                        onClick={(event) => {
                                            event.stopPropagation();
                                            props.onDelete(project.id);
                                        }}
                                    />
                                </Tooltip>
                            </div>
                        );
                    }) : (
                        <div className="rounded-xl border border-dashed border-black/[0.1] px-3 py-6 text-center text-[11px] leading-5 text-stone-400 dark:border-white/[0.08] dark:text-stone-500">
                            还没有项目
                            <br />
                            从一条参考片开始
                        </div>
                    )}
                </div>
            </div>
            <div className="border-t border-black/[0.06] px-4 py-3 text-[10px] leading-5 text-stone-400 dark:border-white/[0.07] dark:text-stone-500">
                项目和素材仅保存在本机
            </div>
        </aside>
    );
}


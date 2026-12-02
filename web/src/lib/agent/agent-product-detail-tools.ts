import { nanoid } from "nanoid";

import { buildSkillCandidate, findBestSkill } from "@/lib/product-detail/skills";
import { resolveProductDetailImageModel } from "@/lib/product-detail/models";
import { applyCanvasAgentOps, summarizeCanvasAgentChanges, type CanvasAgentOp, type CanvasAgentSnapshot } from "@/lib/canvas/canvas-agent-ops";
import { getCreateModelPlaza, type CreateModelPlazaGroup } from "@/services/create-account";
import { requestProductDetailStoryboard } from "@/services/product-detail/storyboard";
import { createProductDetailFromImages, type DetailSourceImage } from "@/services/product-detail/from-images";
import { useConfigStore, modelOptionName } from "@/stores/use-config-store";
import { useCanvasStore } from "@/stores/canvas/use-canvas-store";
import { useProductDetailStore } from "@/stores/use-product-detail-store";
import { useUserStore } from "@/stores/use-user-store";
import type { ProductBriefPatch, ProductDetailProject, StoryboardPage } from "@/types/product-detail";

export const PRODUCT_DETAIL_TOOL_NAMES = [
    "product_detail_list_projects",
    "product_detail_get_project",
    "product_detail_create_project",
    "product_detail_generate_from_images",
    "product_detail_update_brief",
    "product_detail_generate_storyboard",
    "product_detail_estimate_cost",
    "product_detail_apply_to_canvas",
    "product_detail_generation_status",
] as const;

export type ProductDetailToolName = (typeof PRODUCT_DETAIL_TOOL_NAMES)[number];

export const PRODUCT_DETAIL_WRITE_TOOLS = new Set<ProductDetailToolName>([
    "product_detail_create_project",
    "product_detail_generate_from_images",
    "product_detail_update_brief",
    "product_detail_generate_storyboard",
    "product_detail_apply_to_canvas",
]);

export type ProductDetailToolContext = {
    canvasSnapshot?: CanvasAgentSnapshot | null;
    applyOps?: (ops?: CanvasAgentOp[]) => CanvasAgentSnapshot;
};

export type ProductDetailToolExecution = {
    result: unknown;
    canvasSnapshot?: CanvasAgentSnapshot;
};

export const PRODUCT_DETAIL_TOOL_LABELS: Record<ProductDetailToolName, string> = {
    product_detail_list_projects: "读取商品详情项目",
    product_detail_get_project: "读取商品详情项目状态",
    product_detail_create_project: "新建商品详情项目",
    product_detail_generate_from_images: "按图片顺序生成详情页",
    product_detail_update_brief: "更新商品 Brief",
    product_detail_generate_storyboard: "生成商品详情分镜",
    product_detail_estimate_cost: "预估详情页生成费用",
    product_detail_apply_to_canvas: "应用详情页方案到画布",
    product_detail_generation_status: "查询详情页生成状态",
};

export function isProductDetailTool(name: string): name is ProductDetailToolName {
    return (PRODUCT_DETAIL_TOOL_NAMES as readonly string[]).includes(name);
}

export async function runProductDetailTool(
    name: ProductDetailToolName,
    input: Record<string, unknown>,
    context: ProductDetailToolContext = {},
): Promise<ProductDetailToolExecution> {
    await ensureProductDetailWorkspace();
    switch (name) {
        case "product_detail_generate_from_images":
            return generateFromImages(input, context);
        case "product_detail_create_project":
            return { result: createProject(input) };
        case "product_detail_list_projects":
            return { result: listProjects(input) };
        case "product_detail_get_project":
            return { result: compactProject(resolveProject(input)) };
        case "product_detail_update_brief":
            return { result: updateBrief(input) };
        case "product_detail_generate_storyboard":
            return { result: await generateStoryboard(input) };
        case "product_detail_estimate_cost":
            return { result: await estimateCost(input) };
        case "product_detail_apply_to_canvas":
            return applyToCanvas(input, context);
        case "product_detail_generation_status":
            return { result: generationStatus(input, context.canvasSnapshot) };
        default:
            throw new Error(`未知商品详情工具：${name}`);
    }
}

async function ensureProductDetailWorkspace() {
    const store = useProductDetailStore.getState();
    if (store.loading || store.workspace.projects.length || store.workspace.skills.length) return;
    await store.load();
}


function generateFromImages(input: Record<string, unknown>, context: ProductDetailToolContext): ProductDetailToolExecution {
    const snapshot = context.canvasSnapshot || null;
    const explicitNodeIds = Array.isArray(input.imageNodeIds) ? input.imageNodeIds.filter((value): value is string => typeof value === "string") : [];
    const selectedNodeIds = explicitNodeIds.length ? explicitNodeIds : snapshot ? orderedSelectedNodeIds(snapshot) : [];
    let images: DetailSourceImage[] = snapshot ? detailImagesFromCanvas(snapshot, selectedNodeIds, input) : [];
    const projectHint = String(input.projectId || "").trim();
    if (!images.length && projectHint) {
        const project = resolveProject({ projectId: projectHint });
        images = detailImagesFromProject(project, input);
    }
    if (!images.length && Array.isArray(input.assetIds)) {
        const projectId = projectHint || String(useProductDetailStore.getState().workspace.activeProjectId || "");
        const project = projectId ? useProductDetailStore.getState().workspace.projects.find((item) => item.id === projectId) : undefined;
        if (project) images = detailImagesFromProject(project, input);
    }
    if (!images.length) throw new Error("请选择至少一张图片");
    const platform = input.platform === "taobao" || input.platform === "tmall" || input.platform === "jd" || input.platform === "pdd" ? input.platform : "tmall";
    const generated = createProductDetailFromImages({
        projectId: projectHint || undefined,
        name: typeof input.name === "string" ? input.name : undefined,
        platform,
        images,
    });
    const project = resolveProject({ projectId: generated.projectId });
    const execution = context.applyOps && snapshot
        ? applyToCanvas({ ...input, projectId: project.id, autoRun: false, replaceExisting: input.replaceExisting === true }, context)
        : { result: { ok: true, projectId: project.id, pageCount: generated.storyboard.pages.length } };
    return {
        ...execution,
        result: {
            ...(execution.result && typeof execution.result === "object" ? execution.result : {}),
            source: snapshot ? "canvas" : "workbench",
            projectId: project.id,
            pageCount: generated.storyboard.pages.length,
            images: generated.assets.map((asset, index) => ({ order: index + 1, assetId: asset.id, name: asset.name, storageKey: asset.storageKey, url: asset.url })),
        },
    };
}

function orderedSelectedNodeIds(snapshot: CanvasAgentSnapshot) {
    const selected = new Set(snapshot.selectedNodeIds);
    return snapshot.nodes.filter((node) => selected.has(node.id)).sort((a, b) => a.position.y - b.position.y || a.position.x - b.position.x).map((node) => node.id);
}

function detailImagesFromCanvas(snapshot: CanvasAgentSnapshot, nodeIds: string[], input: Record<string, unknown>): DetailSourceImage[] {
    if (!nodeIds.length) throw new Error("请先在画布中选择图片节点，或在 imageNodeIds 中传入顺序");
    const nodeMap = new Map(snapshot.nodes.map((node) => [node.id, node]));
    const orderedNodes: typeof snapshot.nodes = [];
    for (const id of nodeIds) {
        const node = nodeMap.get(id);
        if (!node) throw new Error(`画布节点不存在：${id}`);
        if (node.type === "group") {
            orderedNodes.push(...snapshot.nodes.filter((item) => item.metadata?.groupId === node.id).sort((a, b) => a.position.y - b.position.y || a.position.x - b.position.x));
        } else {
            orderedNodes.push(node);
        }
    }
    return orderedNodes.flatMap((node) => {
        const metadata = node.metadata || {};
        if (node.type !== "image" && !metadata.storageKey && !metadata.content) return [];
        const url = typeof metadata.content === "string" && (/^(data:|https?:|blob:)/i.test(metadata.content)) ? metadata.content : undefined;
        if (!metadata.storageKey && !url) return [];
        return [{
            title: node.title || `图片 ${node.id}`,
            storageKey: metadata.storageKey,
            url,
            mimeType: metadata.mimeType || "image/png",
            width: metadata.naturalWidth,
            height: metadata.naturalHeight,
            bytes: metadata.bytes,
            kind: input.assetKind === "reference" ? "reference" as const : "product" as const,
        }];
    }).slice(0, 12);
}

function detailImagesFromProject(project: ProductDetailProject, input: Record<string, unknown>): DetailSourceImage[] {
    const requested = Array.isArray(input.assetIds) ? input.assetIds.filter((value): value is string => typeof value === "string") : [];
    const assetMap = new Map(project.assets.map((asset) => [asset.id, asset]));
    const ordered = requested.length ? requested.map((id) => assetMap.get(id)).filter((asset): asset is NonNullable<typeof asset> => Boolean(asset)) : project.assets.filter((asset) => asset.kind === "product" || asset.kind === "reference");
    return ordered.slice(0, 12).map((asset) => ({
        assetId: asset.id,
        title: asset.name,
        storageKey: asset.storageKey,
        url: asset.url,
        mimeType: asset.mimeType,
        width: asset.width,
        height: asset.height,
        bytes: asset.bytes,
        kind: asset.kind === "reference" ? "reference" as const : "product" as const,
    }));
}

function createProject(input: Record<string, unknown>) {
    const platform = input.platform === "taobao" || input.platform === "tmall" || input.platform === "jd" || input.platform === "pdd" ? input.platform : "tmall";
    const name = String(input.name || "新商品详情页").trim() || "新商品详情页";
    const store = useProductDetailStore.getState();
    const id = store.createProject(name, platform);
    store.selectProject(id);
    return { ok: true, project: compactProject(resolveProject({ projectId: id })) };
}


function listProjects(input: Record<string, unknown>) {
    const { workspace, loading } = useProductDetailStore.getState();
    if (loading) throw new Error("商品详情项目正在加载，请稍后重试");
    const keyword = String(input.keyword || "").trim().toLowerCase();
    const limit = clampInt(input.pageSize, 20, 1, 50);
    const page = clampInt(input.page, 1, 1, 1000);
    const filtered = keyword
        ? workspace.projects.filter((project) => [project.name, project.brief.productName, project.brief.category].some((value) => value.toLowerCase().includes(keyword)))
        : workspace.projects;
    const start = (page - 1) * limit;
    return {
        total: filtered.length,
        page,
        pageSize: limit,
        activeProjectId: workspace.activeProjectId,
        items: filtered.slice(start, start + limit).map(projectSummary),
    };
}

function resolveProject(input: Record<string, unknown>) {
    const { workspace, loading } = useProductDetailStore.getState();
    if (loading) throw new Error("商品详情项目正在加载，请稍后重试");
    const projectId = String(input.projectId || "").trim();
    const project = projectId
        ? workspace.projects.find((item) => item.id === projectId)
        : workspace.projects.find((item) => item.id === workspace.activeProjectId) || workspace.projects[0];
    if (!project) throw new Error(projectId ? `商品详情项目不存在：${projectId}` : "还没有商品详情项目");
    return project;
}

function projectSummary(project: ProductDetailProject) {
    return {
        id: project.id,
        name: project.name,
        status: project.status,
        platform: project.platform,
        productName: project.brief.productName,
        category: project.brief.category,
        pageCount: project.storyboard?.pages.length || 0,
        storyboardStatus: project.storyboard?.status || "missing",
        generatedPages: project.storyboard?.pages.filter((page) => page.generatedAssetId).length || 0,
        canvasProjectId: project.canvasProjectId,
        canvasGroupId: project.canvasGroupId,
        updatedAt: project.updatedAt,
    };
}

function compactProject(project: ProductDetailProject) {
    return {
        ...projectSummary(project),
        brief: project.brief,
        skillIds: project.skillIds,
        imageModel: project.imageModel,
        textModel: project.textModel,
        assets: project.assets.map((asset) => ({ id: asset.id, name: asset.name, kind: asset.kind, mimeType: asset.mimeType, storageKey: asset.storageKey, width: asset.width, height: asset.height, bytes: asset.bytes })),
        storyboard: project.storyboard ? {
            id: project.storyboard.id,
            revision: project.storyboard.revision,
            status: project.storyboard.status,
            warning: project.storyboard.warning,
            pages: project.storyboard.pages.map((page) => ({
                id: page.id,
                order: page.order,
                role: page.role,
                title: page.title,
                message: page.message,
                copy: page.copy,
                visualPrompt: page.visualPrompt,
                status: page.status,
                generatedAssetId: page.generatedAssetId,
                error: page.error,
            })),
        } : undefined,
    };
}

function updateBrief(input: Record<string, unknown>) {
    const project = resolveProject(input);
    const candidate = isRecord(input.patch) ? input.patch : input;
    const patch = pickBriefPatch(candidate);
    if (!Object.keys(patch).length) throw new Error("没有可更新的 Brief 字段");
    useProductDetailStore.getState().updateBrief(project.id, patch);
    const updated = resolveProject({ projectId: project.id });
    return { ok: true, project: compactProject(updated) };
}

async function generateStoryboard(input: Record<string, unknown>) {
    const project = resolveProject(input);
    const config = useConfigStore.getState().config;
    const textModel = project.textModel || config.textModel || config.model;
    if (!textModel) throw new Error("当前没有可用的文本模型");
    const skill = findBestSkill(useProductDetailStore.getState().workspace.skills, project) || buildSkillCandidate(project);
    const storyboard = await requestProductDetailStoryboard(
        { ...config, model: textModel, textModel },
        project.brief,
        skill,
        project.assets,
    );
    useProductDetailStore.getState().setStoryboard(project.id, storyboard);
    return {
        ok: true,
        projectId: project.id,
        pageCount: storyboard.pages.length,
        warning: storyboard.warning || "",
        pages: storyboard.pages.map((page) => ({ id: page.id, order: page.order, role: page.role, title: page.title, status: page.status })),
    };
}

async function estimateCost(input: Record<string, unknown>) {
    const project = resolveProject(input);
    const config = useConfigStore.getState().config;
    const session = useUserStore.getState().session;
    const model = String(input.model || resolveProductDetailImageModel(project, config)).trim();
    const modelName = modelOptionName(model);
    const pageCount = clampInt(input.pageCount, project.storyboard?.pages.length || 0, 0, 80);
    if (!session) return { estimated: false, model: modelName, pages: pageCount, reason: "登录会话不可用" };
    if (!modelName) return { estimated: false, pages: pageCount, reason: "没有可用图片模型" };
    if (!pageCount) return { estimated: false, model: modelName, pages: 0, reason: "还没有分镜页面" };
    try {
        const plaza = await getCreateModelPlaza(session);
        const match = findPlazaModel(plaza.groups, modelName);
        const unitPrice = match ? perRequestPrice(match.model.pricing) : null;
        return {
            estimated: unitPrice != null,
            currency: "CNY",
            model: modelName,
            pages: pageCount,
            unitPrice,
            totalCost: unitPrice == null ? null : unitPrice * pageCount,
            balance: useUserStore.getState().user?.balance,
            reason: unitPrice == null ? "该模型没有可直接计算的按次价格，最终费用以实际用量为准" : "",
        };
    } catch (error) {
        return { estimated: false, model: modelName, pages: pageCount, reason: error instanceof Error ? error.message : String(error) };
    }
}

export type ProductDetailCanvasPlan = {
    ops: CanvasAgentOp[];
    groupId: string;
    pageNodeIds: string[];
    copyNodeIds: string[];
    replaceIds: string[];
    autoRun: boolean;
};

export function buildProductDetailCanvasPlan(project: ProductDetailProject, before: CanvasAgentSnapshot, input: Record<string, unknown>): ProductDetailCanvasPlan {
    const pages = project.storyboard?.pages || [];
    if (!pages.length) throw new Error("请先生成商品详情分镜");
    const replaceIds = input.replaceExisting === true
        ? before.nodes.filter((node) => node.metadata?.productDetailProjectId === project.id || node.id === project.canvasGroupId).map((node) => node.id)
        : [];
    const config = useConfigStore.getState().config;
    const imageModel = String(input.imageModel || resolveProductDetailImageModel(project, config)).trim();
    const startX = finite(input.x, nextCanvasX(before));
    const startY = finite(input.y, 0);
    const width = finite(input.width, 420);
    const height = finite(input.height, 560);
    const copyWidth = finite(input.copyWidth, 280);
    const gap = finite(input.gap, 96);
    const groupId = `product-detail-${project.id}-${nanoid(6)}`;
    const pageNodeIds = pages.map((page) => `product-detail-page-${page.id}`);
    const copyNodeIds = pages.map((page) => `product-detail-copy-${page.id}`);
    const assetMap = new Map(project.assets.map((asset) => [asset.id, asset]));
    const yFor = (index: number) => startY + index * (height + gap);
    const ops: CanvasAgentOp[] = [
        ...(replaceIds.length ? [{ type: "delete_node" as const, ids: replaceIds }] : []),
        ...pages.map((page, index): CanvasAgentOp => {
            const generated = page.generatedAssetId ? assetMap.get(page.generatedAssetId) : undefined;
            return {
                type: "add_node",
                id: pageNodeIds[index],
                nodeType: "image",
                title: `${String(index + 1).padStart(2, "0")} ${page.title}`,
                position: { x: startX, y: yFor(index) },
                width,
                height,
                metadata: {
                    generationMode: "image",
                    generationType: "generation",
                    composerContent: page.visualPrompt,
                    prompt: page.visualPrompt,
                    model: imageModel,
                    size: "3:4",
                    status: page.status === "failed" ? "error" : generated ? "success" : page.status === "generating" ? "loading" : "idle",
                    errorDetails: page.error,
                    storageKey: generated?.storageKey,
                    content: generated?.url,
                    mimeType: generated?.mimeType,
                    bytes: generated?.bytes,
                    naturalWidth: generated?.width,
                    naturalHeight: generated?.height,
                    productDetailProjectId: project.id,
                    productDetailPageId: page.id,
                    productDetailPageRole: page.role,
                    productDetailPageOrder: page.order,
                    productDetailCopy: page.copy,
                    productDetailPlatform: project.platform,
                    productDetailCanvasGroupId: groupId,
                },
            };
        }),
        ...pages.map((page, index): CanvasAgentOp => ({
            type: "add_node",
            id: copyNodeIds[index],
            nodeType: "text",
            title: `文案 ${String(index + 1).padStart(2, "0")}`,
            position: { x: startX + width + 28, y: yFor(index) },
            width: copyWidth,
            height,
            metadata: {
                content: detailPageCopyText(page),
                status: "success",
                fontSize: 16,
                productDetailProjectId: project.id,
                productDetailPageId: page.id,
                productDetailPageRole: page.role,
                productDetailPageOrder: page.order,
                productDetailCopy: page.copy,
                productDetailPlatform: project.platform,
                productDetailCanvasGroupId: groupId,
            },
        })),
        {
            type: "group_nodes",
            ids: [...pageNodeIds, ...copyNodeIds],
            id: groupId,
            title: `${project.name} · 商品详情页`,
        },
    ];
    const referenceNodeIds = Array.isArray(input.referenceNodeIds)
        ? input.referenceNodeIds.filter((value): value is string => typeof value === "string").slice(0, 12)
        : [];
    referenceNodeIds.forEach((fromNodeId) => pageNodeIds.forEach((toNodeId) => ops.push({ type: "connect_nodes", fromNodeId, toNodeId })));
    if (input.autoRun === true) {
        pages.forEach((page, index) => {
            if (page.generatedAssetId || !page.visualPrompt.trim()) return;
            ops.push({ type: "run_generation", nodeId: pageNodeIds[index], mode: "image", prompt: page.visualPrompt });
        });
    }
    return { ops, groupId, pageNodeIds, copyNodeIds, replaceIds, autoRun: input.autoRun === true };
}

function detailPageCopyText(page: StoryboardPage) {
    return page.copy.map((block) => block.text.trim()).filter(Boolean).join("\n");
}

function applyToCanvas(input: Record<string, unknown>, context: ProductDetailToolContext): ProductDetailToolExecution {
    const project = resolveProject(input);
    if (!context.applyOps || !context.canvasSnapshot) return applyToCanvasProject(project, input);
    const before = context.canvasSnapshot;
    const existingGroup = project.canvasGroupId ? before.nodes.find((node) => node.id === project.canvasGroupId && node.type === "group") : undefined;
    if (existingGroup && input.replaceExisting !== true) {
        return {
            result: {
                ok: true,
                alreadyApplied: true,
                projectId: project.id,
                canvasProjectId: before.projectId,
                groupId: existingGroup.id,
                nodeIds: before.nodes.filter((node) => node.metadata?.productDetailProjectId === project.id).map((node) => node.id),
                navigateTo: `/canvas/${before.projectId}`,
                note: "详情页已经应用到当前画布；如需重建，请传 replaceExisting=true",
            },
        };
    }
    const plan = buildProductDetailCanvasPlan(project, before, input);
    const after = context.applyOps(plan.ops);
    useProductDetailStore.getState().updateProject(project.id, (current) => ({ ...current, canvasProjectId: before.projectId, canvasGroupId: plan.groupId }));
    return {
        result: {
            ok: true,
            projectId: project.id,
            canvasProjectId: before.projectId,
            groupId: plan.groupId,
            nodeIds: [...plan.pageNodeIds, ...plan.copyNodeIds],
            autoRun: plan.autoRun,
            navigateTo: `/canvas/${before.projectId}`,
            changeSummary: summarizeCanvasAgentChanges(before, after, plan.ops),
        },
        canvasSnapshot: after,
    };
}

function applyToCanvasProject(project: ProductDetailProject, input: Record<string, unknown>): ProductDetailToolExecution {
    const store = useCanvasStore.getState();
    let canvas = project.canvasProjectId ? store.projects.find((item) => item.id === project.canvasProjectId) : undefined;
    if (!canvas) {
        const id = store.createProject(`${project.name} · 商品详情页`);
        canvas = useCanvasStore.getState().projects.find((item) => item.id === id);
    }
    if (!canvas) throw new Error("创建商品详情画布失败");
    const current = canvas;
    const snapshot: CanvasAgentSnapshot = { projectId: current.id, title: current.title, nodes: current.nodes, connections: current.connections, selectedNodeIds: [], viewport: current.viewport };
    const existingGroup = project.canvasGroupId ? current.nodes.find((node) => node.id === project.canvasGroupId && node.type === "group") : undefined;
    if (existingGroup && input.replaceExisting !== true) {
        return {
            result: {
                ok: true,
                alreadyApplied: true,
                projectId: project.id,
                canvasProjectId: current.id,
                groupId: existingGroup.id,
                nodeIds: current.nodes.filter((node) => node.metadata?.productDetailProjectId === project.id).map((node) => node.id),
                navigateTo: `/canvas/${current.id}`,
                note: "详情页已经应用到对应画布",
            },
        };
    }
    const plan = buildProductDetailCanvasPlan(project, snapshot, { ...input, autoRun: false });
    const after = applyCanvasAgentOps(snapshot, plan.ops.filter((op) => op.type !== "run_generation"));
    useCanvasStore.getState().updateProject(current.id, { nodes: after.nodes, connections: after.connections, viewport: after.viewport });
    useProductDetailStore.getState().updateProject(project.id, (item) => ({ ...item, canvasProjectId: current.id, canvasGroupId: plan.groupId }));
    return {
        result: {
            ok: true,
            projectId: project.id,
            canvasProjectId: current.id,
            groupId: plan.groupId,
            nodeIds: [...plan.pageNodeIds, ...plan.copyNodeIds],
            autoRun: false,
            autoRunDeferred: input.autoRun === true,
            navigateTo: `/canvas/${current.id}`,
            changeSummary: summarizeCanvasAgentChanges(snapshot, after, plan.ops),
            note: input.autoRun === true ? "详情页节点已创建；请在打开画布后确认并触发生成" : "",
        },
    };
}

function generationStatus(input: Record<string, unknown>, snapshot?: CanvasAgentSnapshot | null) {
    const project = resolveProject(input);
    const pages = (project.storyboard?.pages || []).map((page) => {
        const canvasNode = snapshot?.nodes.find((node) => node.metadata?.productDetailPageId === page.id);
        return {
            id: page.id,
            order: page.order,
            title: page.title,
            status: page.status,
            generatedAssetId: page.generatedAssetId,
            error: page.error,
            canvasNodeId: canvasNode?.id,
            canvasStatus: canvasNode?.metadata?.status,
        };
    });
    return {
        projectId: project.id,
        pageCount: pages.length,
        generatedPages: pages.filter((page) => page.generatedAssetId).length,
        allGenerated: pages.length > 0 && pages.every((page) => Boolean(page.generatedAssetId)),
        pages,
    };
}

function pickBriefPatch(input: Record<string, unknown>): ProductBriefPatch {
    const keys: Array<keyof ProductBriefPatch> = [
        "productName", "category", "description", "sellingPoints", "targetAudience", "scenarios", "platform", "pricePosition",
        "visualStyle", "colorPreference", "copyTone", "forbiddenContent", "referenceAssetIds", "productAssetIds", "requiredModules", "assumptions",
    ];
    return Object.fromEntries(keys.filter((key) => key in input).map((key) => [key, input[key]])) as ProductBriefPatch;
}

function findPlazaModel(groups: CreateModelPlazaGroup[], modelName: string) {
    for (const group of groups) {
        const model = group.models.find((item) => item.name === modelName);
        if (model) return { group, model };
    }
    return null;
}

function perRequestPrice(pricing: { per_request_price?: number | null; intervals?: Array<{ per_request_price?: number | null }> | null } | null | undefined) {
    if (!pricing) return null;
    const direct = Number(pricing.per_request_price);
    if (Number.isFinite(direct) && direct > 0) return direct;
    for (const interval of pricing.intervals || []) {
        const value = Number(interval.per_request_price);
        if (Number.isFinite(value) && value > 0) return value;
    }
    return null;
}

function nextCanvasX(snapshot: CanvasAgentSnapshot) {
    return snapshot.nodes.length ? Math.max(...snapshot.nodes.map((node) => node.position.x + node.width)) + 120 : 0;
}

function clampInt(value: unknown, fallback: number, min: number, max: number) {
    const number = Math.floor(Number(value));
    return Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : fallback;
}

function finite(value: unknown, fallback: number) {
    const number = Number(value);
    return Number.isFinite(number) ? number : fallback;
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return Boolean(value && typeof value === "object" && !Array.isArray(value));
}


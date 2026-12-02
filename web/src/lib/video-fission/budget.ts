import type { VideoFissionBudget } from "@/types/video-fission";

export type BudgetEstimate = {
    shotCount: number;
    unitCost?: number;
    totalCost?: number;
    maxCost: number;
    currency: string;
    exceeded: boolean;
    missingPrice: boolean;
};

export function estimateShotBudget(budget: VideoFissionBudget, shotCount: number): BudgetEstimate {
    const unitCost = Number.isFinite(budget.unitShotCost) && (budget.unitShotCost || 0) > 0 ? budget.unitShotCost : undefined;
    const totalCost = unitCost === undefined ? undefined : Number((unitCost * Math.max(0, shotCount)).toFixed(4));
    return {
        shotCount,
        unitCost,
        totalCost,
        maxCost: budget.maxCost,
        currency: budget.currency,
        exceeded: totalCost !== undefined && totalCost > budget.maxCost,
        missingPrice: unitCost === undefined,
    };
}

export function budgetGate(budget: VideoFissionBudget, shotCount: number): { ok: boolean; message: string; estimate: BudgetEstimate } {
    const estimate = estimateShotBudget(budget, shotCount);
    if (estimate.exceeded) return { ok: false, message: `预计 ${estimate.totalCost} ${estimate.currency}，超过预算上限 ${estimate.maxCost} ${estimate.currency}`, estimate };
    if (estimate.missingPrice) return { ok: true, message: "未配置单镜价格，生成前仍需按后台价格确认", estimate };
    return { ok: true, message: `预计 ${estimate.totalCost} ${estimate.currency}`, estimate };
}

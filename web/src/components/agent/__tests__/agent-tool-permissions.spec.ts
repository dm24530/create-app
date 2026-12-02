import { describe, expect, it } from "vitest";

import { isAgentWriteTool, isCanvasWriteTool } from "@/components/agent/agent-event-formatters";

describe("agent tool permissions", () => {
    it("requires confirmation for all canvas and domain writes", () => {
        for (const name of [
            "canvas_apply_ops",
            "canvas_create_attachment_nodes",
            "product_detail_create_project",
            "product_detail_generate_from_images",
            "product_detail_update_brief",
            "product_detail_generate_storyboard",
            "product_detail_apply_to_canvas",
            "workbench_image_generate",
            "workbench_video_generate",
            "assets_add",
            "site_navigate",
        ]) {
            expect(isAgentWriteTool(name), name).toBe(true);
        }
    });

    it("does not require confirmation for read-only tools", () => {
        for (const name of [
            "canvas_get_state",
            "generation_get_status",
            "product_detail_get_project",
            "product_detail_estimate_cost",
            "product_detail_generation_status",
            "prompts_search",
            "assets_list",
        ]) {
            expect(isAgentWriteTool(name), name).toBe(false);
        }
    });

    it("keeps the lower-level canvas write check narrow", () => {
        expect(isCanvasWriteTool("canvas_apply_ops")).toBe(true);
        expect(isCanvasWriteTool("product_detail_apply_to_canvas")).toBe(false);
    });
});

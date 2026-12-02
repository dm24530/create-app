import { beforeEach, describe, expect, it, vi } from "vitest";

import { createEmptyWorkspace } from "@/lib/product-detail/defaults";
import { createProductDetailFromImages } from "@/services/product-detail/from-images";
import { useProductDetailStore } from "@/stores/use-product-detail-store";

vi.mock("@/services/product-detail/storage", () => ({
    loadProductDetailWorkspace: vi.fn(async () => createEmptyWorkspace()),
    saveProductDetailWorkspace: vi.fn(async () => undefined),
    clearProductDetailWorkspace: vi.fn(async () => undefined),
}));

describe("create product detail from ordered images", () => {
    beforeEach(() => {
        useProductDetailStore.setState({ workspace: createEmptyWorkspace(), loading: false, saving: false, error: "" });
    });

    it("creates one ready page per selected image and preserves order", () => {
        const projectId = useProductDetailStore.getState().createProject("测试详情页", "tmall");
        useProductDetailStore.getState().selectProject(projectId);
        const result = createProductDetailFromImages({
            projectId,
            name: "夏日凉感被",
            platform: "tmall",
            images: [
                { title: "主图", url: "/image-1.png", mimeType: "image/png", width: 750, height: 1000 },
                { title: "材质图", url: "/image-2.png", mimeType: "image/png", width: 750, height: 1000 },
                { title: "场景图", url: "/image-3.png", mimeType: "image/png", width: 750, height: 1000 },
            ],
        });
        expect(result.storyboard.pages).toHaveLength(3);
        expect(result.storyboard.pages.map((page) => page.order)).toEqual([1, 2, 3]);
        expect(result.storyboard.pages.map((page) => page.generatedAssetId)).toEqual(result.assets.map((asset) => asset.id));
        expect(result.storyboard.pages.map((page) => page.role)).toEqual(["hero", "core-benefit", "feature-detail"]);
        expect(result.storyboard.pages.every((page) => page.status === "ready")).toBe(true);
        const project = useProductDetailStore.getState().workspace.projects.find((item) => item.id === projectId);
        expect(project?.name).toBe("夏日凉感被");
        expect(project?.assets).toHaveLength(3);
    });
});

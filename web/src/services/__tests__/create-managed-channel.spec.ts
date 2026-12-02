import { describe, expect, it, vi } from "vitest";

import { afterEach, beforeEach } from "vitest";
import { configureCreateWorkspace, getManagedKeySelection, loadCreateVideoCapabilities, resolveManagedCredentials, switchManagedKey, type CreateManagedGroup, type CreateManagedKey } from "../create-managed-channel";
import type { CreateSession } from "../create-auth";
import { useConfigStore } from "@/stores/use-config-store";

const session: CreateSession = {
    accessToken: "token",
    refreshToken: "refresh",
    expiresAt: Date.now() + 60_000,
    user: { id: 1, username: "u", email: "u@example.com", role: "user" },
};

const restrictedSession: CreateSession = {
    ...session,
    user: { ...session.user, allowed_groups: [10] },
};
const imageGroup: CreateManagedGroup = { id: 10, name: "image", platform: "openai", allow_image_generation: true };
const videoGroup: CreateManagedGroup = { id: 11, name: "video", platform: "grok", video_capable: true };
const textGroup: CreateManagedGroup = { id: 13, name: "deepseek text", platform: "deepseek" };
const compositeGroup: CreateManagedGroup = { id: 12, name: "composite", platform: "composite", allow_image_generation: true, video_capable: true };

function key(id: number, group: CreateManagedGroup): CreateManagedKey {
    return { id, key: `sk-${id}`, name: `key-${id}`, status: "active", group };
}

describe("managed Create credentials", () => {
    beforeEach(() => localStorage.clear());
    afterEach(() => vi.unstubAllGlobals());
    it("loads per-model video capabilities for the selected group from the server", async () => {
        vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
            ok: true,
            status: 200,
            text: async () => JSON.stringify({
                code: 0,
                data: [{
                    platforms: [{
                        groups: [{ id: videoGroup.id }],
                        supported_models: [{
                            name: "brand-new-video",
                            video_capabilities: {
                                protocol: "seedance_video",
                                min_duration: 4,
                                max_duration: 12,
                                default_duration: 8,
                                resolutions: ["720p"],
                                aspect_ratios: ["16:9"],
                                slots: { first_frame: 1, last_frame: 0, reference_image: 2, reference_video: 1, reference_audio: 0 },
                            },
                        }],
                    }],
                }],
            }),
        }));

        const capabilities = await loadCreateVideoCapabilities(session, videoGroup.id);

        expect(capabilities["brand-new-video"]).toMatchObject({
            protocol: "seedance_video",
            default_duration: 8,
            resolutions: ["720p"],
        });
        expect(vi.mocked(fetch)).toHaveBeenCalledWith("/api/v1/models/available", expect.objectContaining({
            credentials: "include",
        }));
    });
    it("reuses a composite key for image and video", async () => {
        const composite = key(1, compositeGroup);
        const result = await resolveManagedCredentials(session, {
            listKeys: vi.fn().mockResolvedValue([composite]),
            listGroups: vi.fn().mockResolvedValue([imageGroup, videoGroup]),
            createKey: vi.fn(),
            loadModels: vi.fn(),
        });
        expect(result.imageKey.id).toBe(1);
        expect(result.videoKey?.id).toBe(1);
    });

    it("reuses separate image and video keys", async () => {
        const result = await resolveManagedCredentials(session, {
            listKeys: vi.fn().mockResolvedValue([key(1, imageGroup), key(2, videoGroup)]),
            listGroups: vi.fn().mockResolvedValue([imageGroup, videoGroup]),
            createKey: vi.fn(),
            loadModels: vi.fn(),
        });
        expect(result.imageKey.id).toBe(1);
        expect(result.videoKey?.id).toBe(2);
    });

    it("keeps every active backend key available for switching", async () => {
        const result = await resolveManagedCredentials(restrictedSession, {
            listKeys: vi.fn().mockResolvedValue([key(1, compositeGroup), key(2, imageGroup)]),
            listGroups: vi.fn().mockResolvedValue([imageGroup, videoGroup, compositeGroup]),
            createKey: vi.fn(),
            loadModels: vi.fn(),
        });

        expect(result.activeKeys.map((item) => item.id)).toEqual([1, 2]);
        expect(result.groups.map((item) => item.id)).toEqual([10, 11, 12]);
        expect(result.imageKey.id).toBe(1);
    });

    it("does not borrow text models from another active key", async () => {
        localStorage.setItem("create-canvas:selected-image-key-id", "1");
        const deps = {
            listKeys: vi.fn().mockResolvedValue([key(1, imageGroup), key(2, compositeGroup)]),
            listGroups: vi.fn().mockResolvedValue([imageGroup, compositeGroup]),
            createKey: vi.fn(),
            loadModels: vi.fn().mockImplementation(async (apiKey: string) => {
                if (apiKey === "sk-1") return ["gpt-image-2"];
                if (apiKey === "sk-2") return ["gpt-5.5", "minimax-m2.5", "grok-imagine-video"];
                return [];
            }),
        };

        await configureCreateWorkspace(restrictedSession, deps, { force: true });
        const config = useConfigStore.getState().config;

        expect(config.channels.find((channel) => channel.id === "create-managed-text")).toBeUndefined();
        expect(config.textModel).toBe("");
        expect(config.channels.find((channel) => channel.id === "create-managed-image")?.apiKey).toBe("sk-1");
    });
    it("creates the missing capable key", async () => {
        const createKey = vi.fn().mockImplementation(async (_session, name, groupId) => key(3, groupId === 10 ? imageGroup : videoGroup));
        const result = await resolveManagedCredentials(session, {
            listKeys: vi.fn().mockResolvedValue([]),
            listGroups: vi.fn().mockResolvedValue([imageGroup, videoGroup]),
            createKey,
            loadModels: vi.fn(),
        });
        expect(createKey).toHaveBeenCalledTimes(2);
        expect(createKey).toHaveBeenNthCalledWith(1, session, "图片创作", 10);
        expect(createKey).toHaveBeenNthCalledWith(2, session, "视频创作", 11);
        expect(result.imageKey.id).toBe(3);
    });

    it("fails when no image-capable group exists", async () => {
        await expect(resolveManagedCredentials(session, {
            listKeys: vi.fn().mockResolvedValue([]),
            listGroups: vi.fn().mockResolvedValue([videoGroup]),
            createKey: vi.fn(),
            loadModels: vi.fn(),
        })).rejects.toThrow("NO_IMAGE_CREATION_SERVICE");
    });

    it("configures image and video models into the canvas workbench", async () => {
        await configureCreateWorkspace(session, {
            listKeys: vi.fn().mockResolvedValue([key(1, compositeGroup)]),
            listGroups: vi.fn().mockResolvedValue([compositeGroup]),
            createKey: vi.fn(),
            loadModels: vi.fn().mockResolvedValue(["gpt-image-2", "grok-imagine-video", "gpt-5.5"]),
        });
        const config = useConfigStore.getState().config;
        expect(config.channels[0]?.id).toBe("create-managed");
        expect(config.imageModel).toContain("gpt-image-2");
        expect(config.videoModel).toContain("grok-imagine-video");
        expect(config.textModel).toContain("gpt-5.5");
    });

    it("keeps image and video channels scoped to their own capabilities", async () => {
        const deps = {
            listKeys: vi.fn().mockResolvedValue([key(1, imageGroup), key(2, videoGroup)]),
            listGroups: vi.fn().mockResolvedValue([imageGroup, videoGroup]),
            createKey: vi.fn(),
            loadModels: vi.fn().mockResolvedValue(["gpt-image-2", "gpt-5.5", "muse-video", "seedance-2.0"]),
        }
        await configureCreateWorkspace(session, deps)
        const config = useConfigStore.getState().config
        const imageChannel = config.channels.find((channel) => channel.id === "create-managed-image")
        const videoChannel = config.channels.find((channel) => channel.id === "create-managed-video")

        expect(imageChannel?.models.map((model) => `${model.name}:${model.capability}`)).toEqual(["gpt-image-2:image", "gpt-5.5:text"])
        expect(videoChannel?.models.map((model) => `${model.name}:${model.capability}`)).toEqual([
            "muse-video:video",
            "seedance-2.0:video",
        ])
    })

    it("keeps a separate text key switchable but does not use it implicitly", async () => {
        const deps = {
            listKeys: vi.fn().mockResolvedValue([key(1, imageGroup), key(2, videoGroup), key(3, textGroup)]),
            listGroups: vi.fn().mockResolvedValue([imageGroup, videoGroup, textGroup]),
            createKey: vi.fn(),
            loadModels: vi.fn().mockImplementation(async (apiKey: string) => {
                if (apiKey === "sk-1") return ["gpt-image-2"];
                if (apiKey === "sk-2") return ["grok-imagine-video"];
                if (apiKey === "sk-3") return ["deepseek-v4.1-flash-1017"];
                return [];
            }),
        };
        await configureCreateWorkspace(session, deps, { force: true });
        const config = useConfigStore.getState().config;

        expect(config.channels.find((channel) => channel.id === "create-managed-text")).toBeUndefined();
        expect(config.textModel).toBe("");
    });

    it("uses the structured group catalog when /v1/models contains only image models", async () => {
        const deps = {
            listKeys: vi.fn().mockResolvedValue([key(1, imageGroup), key(2, videoGroup)]),
            listGroups: vi.fn().mockResolvedValue([imageGroup, videoGroup]),
            createKey: vi.fn(),
            loadModels: vi.fn().mockImplementation(async (apiKey: string) => apiKey === "sk-2" ? ["gpt-image-1", "gpt-image-2"] : ["gpt-image-2"]),
            loadVideoCatalog: vi.fn().mockResolvedValue({
                models: ["muse-video", "seedance-2.5", "wan3.0-video"],
                capabilities: {
                    "muse-video": { protocol: "muse_video", min_duration: 1, max_duration: 30, default_duration: 5 },
                    "seedance-2.5": { protocol: "seedance_video", min_duration: 4, max_duration: 15, default_duration: 5 },
                    "wan3.0-video": { protocol: "seedance_video", min_duration: 2, max_duration: 30, default_duration: 5 },
                },
            }),
        };

        await configureCreateWorkspace(session, deps, { force: true });
        const config = useConfigStore.getState().config;
        const videoChannel = config.channels.find((channel) => channel.id === "create-managed-video");

        expect(videoChannel?.models.map((model) => `${model.name}:${model.capability}`)).toEqual([
            "muse-video:video",
            "seedance-2.5:video",
            "wan3.0-video:video",
        ]);
        expect(videoChannel?.models.some((model) => model.name.startsWith("gpt-image"))).toBe(false);
        expect(config.videoModel).toContain("video");
    });
    it("separates image-only and video-only groups using catalog capabilities", async () => {
        const deps = {
            listKeys: vi.fn().mockResolvedValue([key(1, compositeGroup), key(2, videoGroup)]),
            listGroups: vi.fn().mockResolvedValue([compositeGroup, videoGroup]),
            createKey: vi.fn(),
            loadModelCatalog: vi.fn().mockResolvedValue({
                "12": { imageModels: ["gpt-image-2"], videoModels: [], videoCapabilities: {} },
                "11": { imageModels: [], videoModels: ["muse-video"], videoCapabilities: { "muse-video": { protocol: "muse_video", min_duration: 1, max_duration: 30, default_duration: 5 } } },
            }),
            loadModels: vi.fn().mockImplementation(async (apiKey: string) => apiKey === "sk-1" ? ["gpt-image-2"] : ["gpt-image-1"]),
            loadVideoCatalog: vi.fn().mockResolvedValue({ models: ["muse-video"], capabilities: { "muse-video": { protocol: "muse_video", min_duration: 1, max_duration: 30, default_duration: 5 } } }),
        };

        await configureCreateWorkspace(session, deps, { force: true });
        const config = useConfigStore.getState().config;
        const imageChannel = config.channels.find((channel) => channel.id === "create-managed-image");
        const videoChannel = config.channels.find((channel) => channel.id === "create-managed-video");

        expect(imageChannel?.models.map((model) => model.name)).toEqual(["gpt-image-2"]);
        expect(videoChannel?.models.map((model) => model.name)).toEqual(["muse-video"]);
        expect(videoChannel?.models.some((model) => model.name.startsWith("gpt-image"))).toBe(false);
    });
    it("classifies new video models from server capability metadata instead of their names", async () => {
        const deps = {
            listKeys: vi.fn().mockResolvedValue([key(1, imageGroup), key(2, videoGroup)]),
            listGroups: vi.fn().mockResolvedValue([imageGroup, videoGroup]),
            createKey: vi.fn(),
            loadModels: vi.fn().mockImplementation(async (apiKey: string) => apiKey === "sk-2" ? ["brand-new-video"] : ["gpt-image-2"]),
            loadVideoCapabilities: vi.fn().mockResolvedValue({
                "brand-new-video": {
                    protocol: "seedance_video",
                    min_duration: 4,
                    max_duration: 12,
                    default_duration: 8,
                    resolutions: ["720p"],
                    aspect_ratios: ["16:9"],
                    slots: { first_frame: 1, last_frame: 0, reference_image: 2, reference_video: 1, reference_audio: 0 },
                },
            }),
        };
        await configureCreateWorkspace(session, deps, { force: true });
        const config = useConfigStore.getState().config;
        const videoChannel = config.channels.find((channel) => channel.id === "create-managed-video");
        const model = videoChannel?.models.find((item) => item.name === "brand-new-video");
        expect(model?.capability).toBe("video");
        expect(model?.videoCapabilities?.protocol).toBe("seedance_video");
        expect(config.videoModel).toContain("brand-new-video");
    });
    it("selects image and video keys independently", async () => {
        const keys = [key(1, imageGroup), key(2, imageGroup), key(3, videoGroup)];
        const deps = {
            listKeys: vi.fn().mockResolvedValue(keys),
            listGroups: vi.fn().mockResolvedValue([imageGroup, videoGroup]),
            createKey: vi.fn(),
            loadModels: vi.fn().mockResolvedValue(["gpt-image-2", "grok-imagine-video", "gpt-5.5"]),
        };
        await configureCreateWorkspace(session, deps);
        expect(getManagedKeySelection()).toEqual({ imageKeyId: 1, videoKeyId: 3 });

        await switchManagedKey(session, keys[1], "image", deps);
        expect(getManagedKeySelection()).toEqual({ imageKeyId: 2, videoKeyId: 3 });
        const config = useConfigStore.getState().config;
        expect(config.channels.find((channel) => channel.id === "create-managed-image")?.apiKey).toBe("sk-2");
        expect(config.channels.find((channel) => channel.id === "create-managed-video")?.apiKey).toBe("sk-3");
    });
});

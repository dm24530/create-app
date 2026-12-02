import { describe, expect, it } from "vitest";

import { buildImageLog, normalizeImageLogConfig, readImageLogs, removeImageFromLogs, removeImagesFromLogs, serializeImageLog } from "@/lib/workbench/image-log";
import { buildVideoLog, normalizeVideoLogConfig, serializeVideoLog } from "@/lib/workbench/video-log";
import type { ImageGenerationLog, ImageGenerationLogConfig, VideoGenerationLog, VideoGenerationLogConfig } from "@/types/workbench";

const imageConfig: ImageGenerationLogConfig = {
    model: "image-model",
    imageModel: "image-model",
    quality: "high",
    size: "1024x1536",
    count: "2",
};

const videoConfig: VideoGenerationLogConfig = {
    model: "video-model",
    videoModel: "video-model",
    size: "1280x720",
    vquality: "720p",
    videoSeconds: "8",
    videoDurationAuto: false,
    videoGenerateAudio: "true",
    videoWatermark: "false",
    videoMode: "frames",
};

describe("workbench log helpers", () => {
    it("builds and serializes image logs without persisting durable blob payloads", () => {
        const log = buildImageLog({
            prompt: "一杯冰咖啡",
            model: "image-model",
            config: imageConfig,
            references: [{ id: "ref-1", name: "ref.png", type: "image/png", dataUrl: "data:image/png;base64,AA", storageKey: "image:ref" }],
            durationMs: 1200,
            successCount: 2,
            failCount: 0,
            status: "success",
            images: [{ id: "img-1", dataUrl: "data:image/png;base64,AA", storageKey: "image:1", durationMs: 900, width: 1024, height: 1536, bytes: 2 }],
        });

        expect(log.imageCount).toBe(2);
        expect(log.size).toBe("1024x1536");
        const serialized = serializeImageLog(log);
        expect(serialized.images[0].dataUrl).toBe("");
        expect(serialized.references[0].dataUrl).toBe("");
    });

    it("removes an image from its log and updates the image counts", () => {
        const log = buildImageLog({
            id: "log-multi",
            prompt: "商品图",
            model: "image-model",
            config: { ...imageConfig, count: "2" },
            references: [],
            durationMs: 1200,
            successCount: 2,
            failCount: 0,
            status: "success",
            images: [
                { id: "img-1", dataUrl: "", durationMs: 300, width: 1024, height: 1536, bytes: 10 },
                { id: "img-2", dataUrl: "", durationMs: 300, width: 1024, height: 1536, bytes: 10 },
            ],
        });

        const result = removeImageFromLogs([log], "img-2");

        expect(result).toHaveLength(1);
        expect(result[0].images.map((image) => image.id)).toEqual(["img-1"]);
        expect(result[0].successCount).toBe(1);
        expect(result[0].imageCount).toBe(1);
    });

    it("removes multiple deleted images in one pass without touching unrelated logs", () => {
        const target = buildImageLog({
            id: "log-multi-delete",
            prompt: "批量删除",
            model: "image-model",
            config: { ...imageConfig, count: "3" },
            references: [],
            durationMs: 900,
            successCount: 3,
            failCount: 0,
            status: "success",
            images: [
                { id: "img-a", dataUrl: "", durationMs: 300, width: 1024, height: 1536, bytes: 10 },
                { id: "img-b", dataUrl: "", durationMs: 300, width: 1024, height: 1536, bytes: 10 },
                { id: "img-c", dataUrl: "", durationMs: 300, width: 1024, height: 1536, bytes: 10 },
            ],
        });
        const unrelated = buildImageLog({
            id: "log-unrelated-multi",
            prompt: "其他批量图",
            model: "image-model",
            config: { ...imageConfig, count: "1" },
            references: [],
            durationMs: 900,
            successCount: 1,
            failCount: 0,
            status: "success",
            images: [{ id: "img-keep", dataUrl: "", durationMs: 300, width: 1024, height: 1536, bytes: 10 }],
        });

        const result = removeImagesFromLogs([target, unrelated], new Set(["img-a", "img-c"]));

        expect(result).toHaveLength(2);
        expect(result[0].images.map((image) => image.id)).toEqual(["img-b"]);
        expect(result[0].successCount).toBe(1);
        expect(result[0].imageCount).toBe(1);
        expect(result[1]).toBe(unrelated);
        expect(target.images.map((image) => image.id)).toEqual(["img-a", "img-b", "img-c"]);
    });

    it("drops the log when its last image is removed", () => {
        const log = buildImageLog({
            id: "log-single",
            prompt: "单图",
            model: "image-model",
            config: { ...imageConfig, count: "1" },
            references: [],
            durationMs: 800,
            successCount: 1,
            failCount: 0,
            status: "success",
            images: [{ id: "img-only", dataUrl: "", durationMs: 300, width: 1024, height: 1536, bytes: 10 }],
        });

        expect(removeImageFromLogs([log], "img-only")).toEqual([]);
    });

    it("leaves unrelated logs and the original log objects untouched", () => {
        const log = buildImageLog({
            id: "log-target",
            prompt: "目标图",
            model: "image-model",
            config: { ...imageConfig, count: "1" },
            references: [],
            durationMs: 800,
            successCount: 1,
            failCount: 0,
            status: "success",
            images: [{ id: "img-target", dataUrl: "", durationMs: 300, width: 1024, height: 1536, bytes: 10 }],
        });
        const unrelated = buildImageLog({
            id: "log-unrelated",
            prompt: "其他图",
            model: "image-model",
            config: { ...imageConfig, count: "1" },
            references: [],
            durationMs: 800,
            successCount: 1,
            failCount: 0,
            status: "success",
            images: [{ id: "img-unrelated", dataUrl: "", durationMs: 300, width: 1024, height: 1536, bytes: 10 }],
        });

        const result = removeImageFromLogs([log, unrelated], "img-target");

        expect(result).toEqual([unrelated]);
        expect(result[0]).toBe(unrelated);
        expect(log.images).toHaveLength(1);
    });
    it("can surface storage read failures when deletion reconciliation needs certainty", async () => {
        const failingStore = {
            iterate: async () => {
                throw new Error("storage unavailable");
            },
        } as unknown as LocalForage;

        await expect(readImageLogs(failingStore, async () => undefined)).resolves.toEqual([]);
        await expect(readImageLogs(failingStore, async () => undefined, { throwOnError: true })).rejects.toThrow("storage unavailable");
    });
    it("normalizes legacy image log config fields", () => {
        const log = {
            model: "legacy-image",
            size: "512x512",
            quality: "medium",
            imageCount: 3,
        } as Partial<ImageGenerationLog>;

        expect(normalizeImageLogConfig(log)).toEqual({
            model: "legacy-image",
            imageModel: "legacy-image",
            quality: "medium",
            size: "512x512",
            count: "3",
        });
    });

    it("builds and serializes video logs", () => {
        const log = buildVideoLog({
            prompt: "海边慢镜头",
            model: "video-model",
            config: videoConfig,
            references: [],
            referenceVideos: [],
            referenceAudios: [],
            durationMs: 3000,
            status: "success",
            video: { id: "v1", url: "blob:video", storageKey: "video:1", durationMs: 1000, width: 1280, height: 720, bytes: 4, mimeType: "video/mp4" },
        });

        expect(log.resolution).toBe("720");
        expect(log.seconds).toBe("8");
        expect(serializeVideoLog(log).video?.url).toBe("");
    });

    it("normalizes legacy video log config fields", () => {
        const log = {
            model: "legacy-video",
            size: "1080x1920",
            resolution: "1080",
            seconds: "12",
            status: "failed",
        } as Partial<VideoGenerationLog>;

        expect(normalizeVideoLogConfig(log)).toEqual({
            model: "legacy-video",
            videoModel: "legacy-video",
            size: "1080x1920",
            vquality: "1080",
            videoSeconds: "12",
            videoGenerateAudio: "true",
            videoWatermark: "false",
            videoMode: "frames",
            videoParameters: {},
        });
    });
});
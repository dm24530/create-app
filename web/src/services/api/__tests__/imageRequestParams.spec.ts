import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import axios from "axios";
import type { AiConfig } from "@/types/image";

vi.mock("axios", () => ({
    default: {
        get: vi.fn(),
        post: vi.fn(),
        isCancel: vi.fn(() => false),
        isAxiosError: vi.fn(() => false),
    },
    isCancel: vi.fn(() => false),
    isAxiosError: vi.fn(() => false),
}));

function config(overrides: Partial<AiConfig>): AiConfig {
    return {
        baseUrl: "http://localhost:9899/v1",
        apiKey: "sk-test",
        apiFormat: "openai",
        model: "gpt-image-2",
        imageModel: "gpt-image-2",
        channels: [],
        models: ["gpt-image-2"],
        systemPrompt: "",
        size: "3840x2160",
        quality: "auto",
        outputFormat: "png",
        background: "",
        count: "1",
        ...overrides,
    } as AiConfig;
}

function readyTask(taskId: string, base64 = "aW1hZ2U=") {
    return {
        status: 200,
        data: {
            status: "ready",
            result: {
                data: [{ b64_json: base64, mime_type: "image/png" }],
            },
        },
    };
}

describe("image request parameter forwarding", () => {
    let requestGeneration: typeof import("../image").requestGeneration;
    let requestEdit: typeof import("../image").requestEdit;
    let submitPersistentImageTask: typeof import("../image").submitPersistentImageTask;

    beforeEach(async () => {
        const values = new Map<string, string>();
        vi.stubGlobal("localStorage", {
            getItem: (key: string) => values.get(key) ?? null,
            setItem: (key: string, value: string) => values.set(key, value),
            removeItem: (key: string) => values.delete(key),
            clear: () => values.clear(),
        });
        vi.stubGlobal("window", {
            createDesktop: { isDesktop: true },
            location: { origin: "http://localhost:3001" },
        });
        ({ requestGeneration, requestEdit, submitPersistentImageTask } = await import("../image"));
    });

    afterEach(() => {
        vi.clearAllMocks();
        vi.unstubAllGlobals();
    });

    it("uses the persistent task endpoint for OpenAI image generation", async () => {
        vi.mocked(axios.post).mockResolvedValueOnce({
            status: 200,
            data: {
                id: "imgtask_generation",
                poll_url: "/v1/images/tasks/imgtask_generation",
            },
        });
        vi.mocked(axios.get).mockResolvedValueOnce(readyTask("imgtask_generation"));

        const result = await requestGeneration(
            config({
                size: "3840x2160",
                outputFormat: "png",
                background: "transparent",
            }),
            "draw a cat",
            { clientRequestId: "client-image-test" },
        );

        expect(result).toHaveLength(1);
        expect(result[0]?.dataUrl).toBe("data:image/png;base64,aW1hZ2U=");
        expect(axios.post).toHaveBeenCalledTimes(1);
        const [url, body, options] = vi.mocked(axios.post).mock.calls[0]!;
        expect(url).toBe("http://localhost:9899/v1/images/generations/async");
        expect(body).toMatchObject({
            model: "gpt-image-2",
            prompt: "draw a cat",
            n: 1,
            size: "3840x2160",
            output_format: "png",
            background: "transparent",
        });
        expect((body as Record<string, unknown>).quality).toBeUndefined();
        expect(options?.headers).toMatchObject({
            Authorization: "Bearer sk-test",
            "X-Client-Request-ID": "client-image-test",
        });
        expect(options?.headers).not.toHaveProperty("X-Create-Image-Passthrough");
        expect(axios.get).toHaveBeenCalledWith(
            "http://localhost:9899/v1/images/tasks/imgtask_generation",
            expect.any(Object),
        );
    });

    it("submits desktop image work through the persistent task endpoint", async () => {
        vi.mocked(axios.post).mockResolvedValueOnce({
            status: 200,
            data: {
                id: "imgtask_desktop",
                poll_url: "/v1/images/tasks/imgtask_desktop",
            },
        });

        const task = await submitPersistentImageTask(
            config({}),
            "draw a cat",
            [],
            { clientRequestId: "desktop-task-test" },
        );

        expect(task).toEqual({
            taskId: "imgtask_desktop",
            pollUrl: "http://localhost:9899/v1/images/tasks/imgtask_desktop",
            provider: "openai",
        });
        expect(axios.post).toHaveBeenCalledTimes(1);
        const [url, body, options] = vi.mocked(axios.post).mock.calls[0]!;
        expect(url).toBe("http://localhost:9899/v1/images/generations/async");
        expect(body).toMatchObject({
            model: "gpt-image-2",
            prompt: "draw a cat",
            n: 1,
        });
        expect(options?.headers).not.toHaveProperty("X-Create-Image-Passthrough");
    });

    it("rejects instead of calling a synchronous Gemini endpoint when async tasks are unavailable", async () => {
        vi.mocked(axios.post).mockResolvedValueOnce({ status: 404, data: {} });

        await expect(requestGeneration(
            config({
                model: "gemini-3-pro-image",
                imageModel: "gemini-3-pro-image",
                models: ["gemini-3-pro-image"],
                size: "3840x2160",
            }),
            "draw a cat",
        )).rejects.toThrow(/异步|async/i);

        expect(axios.post).toHaveBeenCalledTimes(1);
        expect(vi.mocked(axios.post).mock.calls[0]?.[0]).toBe("http://localhost:9899/v1/images/generations/async");
        expect(axios.get).not.toHaveBeenCalled();
    });

    it("polls the persistent Gemini task on desktop when available", async () => {
        vi.mocked(axios.post).mockResolvedValueOnce({
            status: 200,
            data: {
                id: "gemini-task",
                poll_url: "/v1/images/tasks/gemini-task",
            },
        });
        vi.mocked(axios.get).mockResolvedValueOnce(readyTask("gemini-task"));

        const result = await requestGeneration(
            config({
                model: "gemini-3-pro-image",
                imageModel: "gemini-3-pro-image",
                models: ["gemini-3-pro-image"],
                size: "3840x2160",
            }),
            "draw a cat",
        );

        expect(result).toHaveLength(1);
        expect(result[0]?.dataUrl).toBe("data:image/png;base64,aW1hZ2U=");
        expect(axios.post).toHaveBeenCalledTimes(1);
        const [url, body, options] = vi.mocked(axios.post).mock.calls[0]!;
        expect(url).toBe("http://localhost:9899/v1/images/generations/async");
        expect(body).toMatchObject({
            model: "gemini-3-pro-image",
            request: {
                contents: [{ role: "user", parts: [{ text: "draw a cat" }] }],
            },
        });
        expect(options?.headers).not.toHaveProperty("X-Create-Image-Passthrough");
        expect(axios.get).toHaveBeenCalledWith(
            "http://localhost:9899/v1/images/tasks/gemini-task",
            expect.any(Object),
        );
        const [, pollOptions] = vi.mocked(axios.get).mock.calls[0]!;
        expect(pollOptions?.headers).not.toHaveProperty("X-Create-Image-Passthrough");
    });

    it("submits one persistent task for each requested image", async () => {
        vi.mocked(axios.post)
            .mockResolvedValueOnce({
                status: 200,
                data: { id: "imgtask_1", poll_url: "/v1/images/tasks/imgtask_1" },
            })
            .mockResolvedValueOnce({
                status: 200,
                data: { id: "imgtask_2", poll_url: "/v1/images/tasks/imgtask_2" },
            });
        vi.mocked(axios.get)
            .mockResolvedValueOnce(readyTask("imgtask_1", "aW1hZ2Ux"))
            .mockResolvedValueOnce(readyTask("imgtask_2", "aW1hZ2Uy"));

        const result = await requestGeneration(config({ count: "2" }), "draw two cats");

        expect(result).toHaveLength(2);
        expect(axios.post).toHaveBeenCalledTimes(2);
        expect(vi.mocked(axios.post).mock.calls.every(([url]) => url === "http://localhost:9899/v1/images/generations/async")).toBe(true);
        expect(axios.get).toHaveBeenCalledTimes(2);
    });

    it("uses the persistent edit endpoint for reference images", async () => {
        vi.mocked(axios.post).mockResolvedValueOnce({
            status: 200,
            data: { id: "imgtask_edit", poll_url: "/v1/images/tasks/imgtask_edit" },
        });
        vi.mocked(axios.get).mockResolvedValueOnce(readyTask("imgtask_edit", "ZWRpdGVk"));
        const reference = {
            id: "reference-1",
            name: "reference.png",
            type: "image/png",
            dataUrl: "data:image/png;base64,aW1hZ2U=",
            requestDataUrlPrepared: true,
        };

        const result = await requestEdit(config({ size: "1024x1024" }), "make it blue", [reference]);

        expect(result).toHaveLength(1);
        expect(axios.post).toHaveBeenCalledTimes(1);
        const [url, body] = vi.mocked(axios.post).mock.calls[0]!;
        expect(url).toBe("http://localhost:9899/v1/images/edits/async");
        expect(body).toBeInstanceOf(FormData);
        const form = body as FormData;
        expect(form.get("model")).toBe("gpt-image-2");
        expect(String(form.get("prompt"))).toContain("make it blue");
        expect(form.get("n")).toBe("1");
        expect(form.get("image")).toBeInstanceOf(File);
        expect(axios.get).toHaveBeenCalledWith(
            "http://localhost:9899/v1/images/tasks/imgtask_edit",
            expect.any(Object),
        );
    });
});

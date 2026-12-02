import { createServer, type Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { requestGeneration } from "../image";
import type { AiConfig } from "@/types/image";

describe("async image submission reconnect integration", () => {
    let server: Server;
    let port = 0;
    let submitAttempts = 0;
    let pollAttempts = 0;
    const requestIds: string[] = [];
    const idempotencyKeys: string[] = [];

    beforeAll(async () => {
        server = createServer((request, response) => {
            const corsHeaders = {
                "Access-Control-Allow-Origin": "http://localhost:3000",
                "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
                "Access-Control-Allow-Headers": "Authorization, Content-Type, X-Client-Request-ID, X-Create-Image-Passthrough, Idempotency-Key",
            };
            if (request.method === "OPTIONS") {
                response.writeHead(204, corsHeaders);
                response.end();
                return;
            }
            const pathname = new URL(request.url || "/", "http://localhost").pathname;
            if (request.method === "POST" && pathname === "/v1/images/generations/async") {
                submitAttempts += 1;
                requestIds.push(String(request.headers["x-client-request-id"] || ""));
                idempotencyKeys.push(String(request.headers["idempotency-key"] || ""));
                if (submitAttempts === 1) {
                    request.socket.destroy();
                    return;
                }
                request.resume();
                response.writeHead(200, { ...corsHeaders, "Content-Type": "application/json" });
                response.end(JSON.stringify({
                    id: "imgtask_network_switch",
                    poll_url: "/v1/images/tasks/imgtask_network_switch",
                }));
                return;
            }
            if (request.method === "GET" && pathname === "/v1/images/tasks/imgtask_network_switch") {
                pollAttempts += 1;
                response.writeHead(200, { ...corsHeaders, "Content-Type": "application/json" });
                response.end(JSON.stringify({
                    status: "ready",
                    result: {
                        data: [{ b64_json: "iVBORw0KGgo=", mime_type: "image/png" }],
                    },
                }));
                return;
            }
            response.writeHead(404, corsHeaders);
            response.end();
        });
        await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
        const address = server.address();
        if (!address || typeof address === "string") throw new Error("test server did not bind");
        port = address.port;
    });

    afterAll(async () => {
        await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    });

    it("retries the idempotent async submit after the first connection is dropped", async () => {
        const config: AiConfig = {
            baseUrl: `http://127.0.0.1:${port}/v1`,
            apiKey: "sk-test",
            apiFormat: "openai",
            model: "gpt-image-2",
            imageModel: "gpt-image-2",
            channels: [],
            models: ["gpt-image-2"],
            systemPrompt: "",
            size: "1024x1024",
            quality: "auto",
            outputFormat: "png",
            background: "",
            count: "1",
        };

        const images = await requestGeneration(config, "network switch test", {
            clientRequestId: "network-switch-integration",
        });

        expect(images).toHaveLength(1);
        expect(images[0]?.dataUrl).toContain("data:image/png;base64,");
        expect(submitAttempts).toBe(2);
        expect(pollAttempts).toBe(1);
        expect(requestIds).toEqual(["network-switch-integration", "network-switch-integration"]);
        expect(idempotencyKeys).toHaveLength(2);
        expect(idempotencyKeys[0]).toBeTruthy();
        expect(idempotencyKeys[1]).toBe(idempotencyKeys[0]);
    }, 15000);
});

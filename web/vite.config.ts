import { setDefaultResultOrder } from "node:dns";
import { Agent as HttpsAgent } from "node:https";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import JavaScriptObfuscator from "javascript-obfuscator";

import { parseChangelog } from "./src/lib/release";

// Some Windows networks resolve Cloudflare to IPv6 without a usable IPv6 route.
// Prefer IPv4 for the local dev proxy so Create requests do not time out with HTTP 500.
setDefaultResultOrder("ipv4first");

const proxyTarget = process.env.VITE_CREATE_API_PROXY_TARGET || "http://127.0.0.1:9899";
const proxyAgent = proxyTarget.startsWith("https://") ? new HttpsAgent({ family: 4, keepAlive: true }) : undefined;

const webDir = dirname(fileURLToPath(import.meta.url));
const localVersion = readFileSync(resolve(webDir, "VERSION"), "utf8").trim() || "dev";
const localChangelog = readFileSync(resolve(webDir, "CHANGELOG.md"), "utf8");

// Expose /plugins/index.json with local plugin files from public/plugins.
// The frontend can discover and list them when enabled; development reads the directory live, while builds emit a static registry.
function localPluginsManifest(): Plugin {
    const pluginsDir = resolve(webDir, "public/plugins");
    const listLocalPlugins = () => {
        try {
            return readdirSync(pluginsDir)
                .filter((file) => file.endsWith(".js"))
                .sort()
                .map((file) => `/plugins/${file}`);
        } catch {
            return [];
        }
    };
    return {
        name: "local-plugins-manifest",
        configureServer(server) {
            server.middlewares.use("/plugins/index.json", (_req, res) => {
                res.setHeader("Content-Type", "application/json");
                res.end(JSON.stringify(listLocalPlugins()));
            });
        },
        generateBundle() {
            this.emitFile({ type: "asset", fileName: "plugins/index.json", source: JSON.stringify(listLocalPlugins()) });
        },
    };
}

// The dev server injects inline scripts (React refresh preamble, HMR client), but the
// production bundle only ships external module scripts. Drop 'unsafe-inline' from script-src
// in builds so the packaged desktop app runs under a strict script policy.
function strictProductionScriptCsp(): Plugin {
    return {
        name: "strict-production-script-csp",
        apply: "build",
        transformIndexHtml(html) {
            return html.replace(/(script-src 'self') 'unsafe-inline' blob:/, "$1 blob:");
        },
    };
}

/** Obfuscate only the desktop distribution, leaving web builds and dev/HMR untouched. */
function obfuscateDesktopChunks(): Plugin {
    return {
        name: "obfuscate-desktop-release-chunks",
        apply: "build",
        enforce: "post",
        generateBundle(_options, bundle) {
            let count = 0;
            for (const [fileName, output] of Object.entries(bundle)) {
                if (output.type !== "chunk" || !fileName.endsWith(".js")) continue;
                output.code = JavaScriptObfuscator.obfuscate(output.code, {
                    target: "browser-no-eval",
                    compact: true,
                    simplify: true,
                    identifierNamesGenerator: "hexadecimal",
                    renameGlobals: false,
                    numbersToExpressions: true,
                    stringArray: true,
                    stringArrayEncoding: ["rc4"],
                    stringArrayThreshold: 1,
                    stringArrayCallsTransform: true,
                    stringArrayCallsTransformThreshold: 0.75,
                    stringArrayIndexShift: true,
                    rotateStringArray: true,
                    shuffleStringArray: true,
                    stringArrayWrappersCount: 3,
                    stringArrayWrappersChainedCalls: true,
                    stringArrayWrappersParametersMaxCount: 4,
                    stringArrayWrappersType: "function",
                    splitStrings: true,
                    splitStringsChunkLength: 8,
                    controlFlowFlattening: true,
                    controlFlowFlatteningThreshold: 0.55,
                    deadCodeInjection: true,
                    deadCodeInjectionThreshold: 0.08,
                    selfDefending: true,
                    debugProtection: false,
                    disableConsoleOutput: false,
                    sourceMap: false,
                }).getObfuscatedCode();
                count += 1;
            }
            this.info(`Obfuscated ${count} desktop JavaScript chunks`);
        },
    };
}

export default defineConfig(({ command, mode }) => ({
    base: process.env.VITE_BASE || "/",
    plugins: [
        react(),
        localPluginsManifest(),
        ...(command === "build" && mode === "desktop" ? [strictProductionScriptCsp(), obfuscateDesktopChunks()] : []),
    ],
    resolve: {
        alias: {
            "@": resolve(webDir, "src"),
        },
    },
    define: {
        __APP_VERSION__: JSON.stringify(localVersion),
        __APP_RELEASES__: JSON.stringify(parseChangelog(localChangelog)),
    },
    build: {
        outDir: resolve(webDir, "dist"),
        emptyOutDir: true,
        // Never ship source maps in distributable builds. This adds friction, not a security boundary.
        sourcemap: false,
    },
    server: {
        host: "0.0.0.0",
        port: 3001,
        proxy: {
            "/api": {
                target: proxyTarget,
                changeOrigin: true,
                ...(proxyAgent ? { agent: proxyAgent } : {}),
            },
            "/v1": {
                target: proxyTarget,
                changeOrigin: true,
                ...(proxyAgent ? { agent: proxyAgent } : {}),
            },
        },
    },
    preview: {
        host: "0.0.0.0",
        port: 3001,
        proxy: {
            "/api": {
                target: proxyTarget,
                changeOrigin: true,
                ...(proxyAgent ? { agent: proxyAgent } : {}),
            },
            "/v1": {
                target: proxyTarget,
                changeOrigin: true,
                ...(proxyAgent ? { agent: proxyAgent } : {}),
            },
        },
    },
}));

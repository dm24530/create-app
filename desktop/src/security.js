const path = require("node:path");

const APP_ORIGIN = "app://create";
const PARTITION = "persist:create-canvas";

function secureWindowOptions(preload) {
  return {
    preload,
    contextIsolation: true,
    nodeIntegration: false,
    sandbox: true,
    webSecurity: true,
    partition: PARTITION,
  };
}

function isTrustedAppUrl(candidate) {
  try {
    const url = new URL(candidate);
    return url.protocol === "app:" && url.hostname === "create";
  } catch {
    return false;
  }
}

function isTrustedRuntimeUrl(candidate, devUrl = "") {
  if (isTrustedAppUrl(candidate)) return true;
  if (!devUrl) return false;
  try {
    return new URL(candidate).origin === new URL(devUrl).origin;
  } catch {
    return false;
  }
}

function isTrustedSecretSender(event, contents, devUrl = "") {
  const frame = event.senderFrame;
  if (!contents || event.sender !== contents || !frame || frame !== contents.mainFrame) return false;
  if (isTrustedAppUrl(frame.url)) return true;
  try {
    const dev = new URL(devUrl);
    return ["http:", "https:"].includes(dev.protocol) &&
      ["localhost", "127.0.0.1", "[::1]"].includes(dev.hostname) &&
      isTrustedRuntimeUrl(frame.url, devUrl);
  } catch {
    return false;
  }
}

function isAllowedExternalUrl(candidate) {
  try {
    const url = new URL(candidate);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

function resolveAppAssetPath(root, requestUrl) {
  const base = path.resolve(root);
  const url = new URL(requestUrl);
  const decoded = decodeURIComponent(url.pathname || "/");
  const requested = decoded === "/" ? "/index.html" : decoded;
  const candidate = path.resolve(base, `.${requested}`);
  if (candidate !== base && !candidate.startsWith(`${base}${path.sep}`)) {
    throw new Error("path escapes app root");
  }
  return candidate;
}

module.exports = {
  APP_ORIGIN,
  PARTITION,
  isAllowedExternalUrl,
  isTrustedAppUrl,
  isTrustedRuntimeUrl,
  isTrustedSecretSender,
  resolveAppAssetPath,
  secureWindowOptions,
};

const path = require("node:path");

const SETTINGS_VERSION = 4;

function normalizeDirectory(raw, fieldName) {
  const value = String(raw || "").trim();
  if (!value) throw new Error(`${fieldName} cannot be empty`);
  if (!path.isAbsolute(value)) throw new Error(`${fieldName} must be an absolute directory path`);
  return path.normalize(value);
}

function normalizeOptionalDirectory(raw) {
  const value = String(raw || "").trim();
  if (!value || !path.isAbsolute(value)) return "";
  return path.normalize(value);
}

function createDefaultSettings({ picturesPath, downloadsPath, env = process.env }) {
  return {
    settingsVersion: SETTINGS_VERSION,
    imageDir: path.join(picturesPath, "Create", "Images"),
    videoDir: path.join(picturesPath, "Create", "Videos"),
    canvasDir: path.join(picturesPath, "Create", "Canvas"),
    otherDir: path.join(downloadsPath, "Create"),
    openFolderAfterSave: false,
    lastSaveDirs: { image: "", video: "", canvas: "", other: "" },
  };
}

function mergeSettings(defaults, persisted) {
  const candidate = {
    ...defaults,
    ...(persisted && typeof persisted === "object" ? persisted : {}),
  };
  return validateSettings(candidate);
}

function validateSettings(settings) {
  return {
    settingsVersion: SETTINGS_VERSION,
    imageDir: normalizeDirectory(settings.imageDir, "Image directory"),
    videoDir: normalizeDirectory(settings.videoDir, "Video directory"),
    canvasDir: normalizeDirectory(settings.canvasDir, "Canvas directory"),
    otherDir: normalizeDirectory(settings.otherDir, "Other download directory"),
    openFolderAfterSave: Boolean(settings.openFolderAfterSave),
    lastSaveDirs: {
      image: normalizeOptionalDirectory(settings.lastSaveDirs?.image),
      video: normalizeOptionalDirectory(settings.lastSaveDirs?.video),
      canvas: normalizeOptionalDirectory(settings.lastSaveDirs?.canvas),
      other: normalizeOptionalDirectory(settings.lastSaveDirs?.other),
    },
  };
}

module.exports = {
  createDefaultSettings,
  mergeSettings,
  validateSettings,
};

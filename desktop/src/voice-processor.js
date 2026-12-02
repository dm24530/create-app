const { spawn } = require("node:child_process");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const ffmpeg = require("@ffmpeg-installer/ffmpeg").path;
const ffprobe = require("@ffprobe-installer/ffprobe").path;

function toBuffer(value) {
  if (Buffer.isBuffer(value)) return value;
  if (value instanceof ArrayBuffer) return Buffer.from(value);
  if (ArrayBuffer.isView(value)) return Buffer.from(value.buffer, value.byteOffset, value.byteLength);
  return null;
}

function run(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { ...options, windowsHide: true });
    let stderr = "";
    child.stderr?.on("data", (chunk) => {
      stderr += chunk.toString();
      if (stderr.length > 12000) stderr = stderr.slice(-12000);
    });
    child.on("error", reject);
    child.on("close", (code) => code === 0 ? resolve() : reject(new Error(`audio processing failed: ${code}\n${stderr.slice(-3000)}`)));
  });
}

async function probeAudio(filePath) {
  const child = spawn(ffprobe, ["-v", "error", "-show_entries", "format=duration", "-of", "json", filePath], { windowsHide: true });
  let stdout = "";
  child.stdout?.on("data", (chunk) => { stdout += chunk.toString(); });
  await new Promise((resolve, reject) => {
    child.on("error", reject);
    child.on("close", (code) => code === 0 ? resolve() : reject(new Error(`ffprobe failed: ${code}`)));
  });
  return Number(JSON.parse(stdout || "{}").format?.duration) || 0;
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

async function processVoiceAudio(payload) {
  if (!payload || typeof payload !== "object") throw new Error("Voice processing payload is required");
  const data = toBuffer(payload.data);
  if (!data?.length) throw new Error("Voice audio is empty");
  if (data.length > 100 * 1024 * 1024) throw new Error("Voice audio is too large");
  const pitchSemitones = clamp(Number(payload.pitchSemitones) || 0, -12, 12);
  const speedFactor = clamp(Number(payload.speedFactor) || 1, 0.5, 2);
  const bassDb = clamp(Number(payload.bassDb) || 0, -12, 12);
  const trebleDb = clamp(Number(payload.trebleDb) || 0, -12, 12);
  const ratio = Math.pow(2, pitchSemitones / 12);
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "create-voice-style-"));
  try {
    const input = path.join(tempDir, "input.audio");
    const output = path.join(tempDir, "output.mp3");
    await fs.writeFile(input, data);
    const filters = ["aresample=48000", "highpass=f=90", "lowpass=f=9500", "acompressor=threshold=-18dB:ratio=3:attack=20:release=250:makeup=2", "treble=g=2:f=6000"];
    if (Math.abs(pitchSemitones) > 0.01) {
      filters.push(`asetrate=${Math.round(48000 * ratio)}`, "aresample=48000", `atempo=${clamp(1 / ratio, 0.5, 2).toFixed(6)}`);
    }
    if (Math.abs(speedFactor - 1) > 0.01) filters.push(`atempo=${speedFactor.toFixed(6)}`);
    if (Math.abs(bassDb) > 0.01) filters.push(`equalizer=f=150:t=q:w=1:g=${bassDb.toFixed(2)}`);
    if (Math.abs(trebleDb) > 0.01) filters.push(`equalizer=f=3500:t=q:w=1:g=${trebleDb.toFixed(2)}`);
    await run(ffmpeg, ["-y", "-i", input, "-af", filters.join(","), "-c:a", "libmp3lame", "-b:a", "192k", output]);
    const result = await fs.readFile(output);
    return {
      data: result,
      mimeType: "audio/mpeg",
      durationMs: Math.round((await probeAudio(output)) * 1000),
      bytes: result.length,
    };
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true });
  }
}

module.exports = { processVoiceAudio };


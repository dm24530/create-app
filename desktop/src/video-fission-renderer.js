const { spawn } = require("node:child_process");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");
function resolveFfmpegBinary() {
  const packages = {
    win32: { x64: "ffmpeg-static-electron-v5-win32-x64", arm64: "ffmpeg-static-electron-v5-win32-arm64", ia32: "ffmpeg-static-electron-v5-win32-ia32" },
    darwin: { x64: "ffmpeg-static-electron-v5-darwin-x64", arm64: "ffmpeg-static-electron-v5-darwin-arm64" },
    linux: { x64: "ffmpeg-static-electron-v5-linux-x64", arm64: "ffmpeg-static-electron-v5-linux-arm64", ia32: "ffmpeg-static-electron-v5-linux-ia32" },
  };
  const packageName = packages[process.platform]?.[process.arch];
  if (packageName) {
    try {
      const candidate = require(packageName);
      if (candidate?.path) return { path: candidate.path, supportsXfade: true };
    } catch {
      // Fall back to the older bundled binary when the optional modern package is absent.
    }
  }
  return { path: require("@ffmpeg-installer/ffmpeg").path, supportsXfade: false };
}

const ffmpegInfo = resolveFfmpegBinary();
const ffmpeg = ffmpegInfo.path;
const ffprobe = require("@ffprobe-installer/ffprobe").path;

const MAX_TOTAL_BYTES = 1024 * 1024 * 1024;
const MAX_SEGMENTS = 24;

function toBuffer(value) {
  if (Buffer.isBuffer(value)) return value;
  if (value instanceof ArrayBuffer) return Buffer.from(value);
  if (ArrayBuffer.isView(value)) return Buffer.from(value.buffer, value.byteOffset, value.byteLength);
  return null;
}

function run(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { ...options, windowsHide: true });
    let stdout = "";
    let stderr = "";
    child.stdout?.on("data", (chunk) => { stdout += chunk.toString(); });
    child.stderr?.on("data", (chunk) => {
      stderr += chunk.toString();
      if (stderr.length > 20000) stderr = stderr.slice(-20000);
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolve({ stdout, stderr });
      else reject(new Error(`${path.basename(command)} exited with ${code}\n${stderr.slice(-4000)}`));
    });
  });
}

function safeTempDirectory(directory) {
  const root = path.resolve(os.tmpdir());
  const resolved = path.resolve(directory);
  if (!resolved.startsWith(`${root}${path.sep}`) || !path.basename(resolved).startsWith("create-video-fission-")) {
    throw new Error("Unsafe temporary directory");
  }
  return resolved;
}

async function probeMedia(filePath) {
  const { stdout } = await run(ffprobe, [
    "-v", "error",
    "-show_entries", "format=duration:stream=codec_type,width,height",
    "-of", "json",
    filePath,
  ]);
  const data = JSON.parse(stdout || "{}");
  const streams = Array.isArray(data.streams) ? data.streams : [];
  const video = streams.find((stream) => stream.codec_type === "video");
  return {
    duration: Number(data.format?.duration) || 0,
    hasAudio: streams.some((stream) => stream.codec_type === "audio"),
    width: Number(video?.width) || 0,
    height: Number(video?.height) || 0,
  };
}

function assTime(ms) {
  const total = Math.max(0, Math.round(ms));
  const hours = Math.floor(total / 3600000);
  const minutes = Math.floor(total / 60000) % 60;
  const seconds = Math.floor(total / 1000) % 60;
  const centiseconds = Math.floor((total % 1000) / 10);
  return `${hours}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}.${String(centiseconds).padStart(2, "0")}`;
}

function appendAigcDisclosure(ass, durationMs) {
  const disclosureStyle = "Style: Disclosure,Microsoft YaHei,34,&H00D9D9D9,&H000000FF,&H00101010,&H55000000,-1,0,0,0,100,100,0,0,1,1,0,9,20,20,24,1";
  if (ass?.includes("[Events]")) {
    const styled = ass.includes("Style: Disclosure") ? ass : ass.replace(/(\[Events\])/, `${disclosureStyle}\n\n$1`);
    return `${styled.trimEnd()}\nDialogue: 0,0:00:00.00,${assTime(durationMs)},Disclosure,,0,0,0,,AI 生成\n`;
  }
  return `[Script Info]\nScriptType: v4.00+\nPlayResX: 1080\nPlayResY: 1920\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\n${disclosureStyle}\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\nDialogue: 0,0:00:00.00,${assTime(durationMs)},Disclosure,,0,0,0,,AI 生成\n`;
}

function appendEndCardCue(ass, startMs, text) {
  const cue = `Dialogue: 0,${assTime(startMs)},${assTime(startMs + 2000)},Bold,,0,0,0,,${String(text || "收藏 · 查看详情").replace(/[{}]/g, "")}`;
  if (ass?.includes("[Events]")) return `${ass.trimEnd()}\n${cue}\n`;
  return [
    "[Script Info]",
    "ScriptType: v4.00+",
    "PlayResX: 1080",
    "PlayResY: 1920",
    "",
    "[V4+ Styles]",
    "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
    "Style: Bold,Microsoft YaHei,48,&H00FFFFFF,&H000000FF,&H00101010,&H66000000,-1,0,0,0,100,100,0,0,1,3,1,2,80,80,150,1",
    "",
    "[Events]",
    "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
    cue,
    "",
  ].join("\n");
}

function xfadeName(value) {
  return value === "slide-left" ? "slideleft" : value === "zoom" ? "zoomin" : "fade";
}

const XFADE_SECONDS = 0.3;

function buildXfadeGraph(segmentDurations, transition, hasEndCard) {
  const durations = segmentDurations.slice();
  if (hasEndCard) durations.push(2);
  const labels = durations.map((_, index) => `[v${index}]`).join("");
  if (!ffmpegInfo.supportsXfade || transition === "none" || durations.some((duration) => duration <= XFADE_SECONDS + 0.1)) {
    return `${labels}concat=n=${durations.length}:v=1:a=0[vbase]`;
  }
  const xfade = transition === "slide-left" ? "slideleft" : transition === "zoom" ? "zoomin" : "fade";
  const parts = [];
  let current = "v0";
  let offset = durations[0];
  for (let index = 1; index < durations.length; index += 1) {
    const next = index === durations.length - 1 ? "vbase" : `vx${index}`;
    parts.push(`[${current}][v${index}]xfade=transition=${xfade}:duration=${XFADE_SECONDS}:offset=${offset.toFixed(3)}[${next}]`);
    current = next;
    offset += durations[index];
  }
  return parts.join(";");
}

async function renderVideoFission(payload) {
  if (!payload || typeof payload !== "object") throw new Error("Render payload is required");
  const segments = Array.isArray(payload.segments) ? payload.segments : [];
  if (!segments.length || segments.length > MAX_SEGMENTS) throw new Error("Render requires 1-24 segments");
  const width = Math.max(240, Math.round(Number(payload.width) || 1080));
  const height = Math.max(240, Math.round(Number(payload.height) || 1920));
  const fps = payload.fps === 24 ? 24 : 30;
  const transition = ["none", "fade", "slide-left", "zoom"].includes(payload.transition) ? payload.transition : "fade";
  let totalBytes = 0;
  const normalizedSegments = segments.map((segment) => {
    const data = toBuffer(segment.data);
    if (!data?.length) throw new Error("A render segment is empty");
    totalBytes += data.length;
    return { ...segment, data, startSec: Math.max(0, Number(segment.startSec) || 0), durationSec: Math.max(0.08, Number(segment.durationSec) || 0.08), sourceDurationSec: Math.max(0.08, Number(segment.sourceDurationSec) || Number(segment.durationSec) || 0.08) };
  });
  const voiceovers = (Array.isArray(payload.voiceovers) ? payload.voiceovers : []).map((item) => {
    const data = toBuffer(item.data);
    if (data?.length) totalBytes += data.length;
    return { ...item, data, startMs: Math.max(0, Number(item.startMs) || 0) };
  }).filter((item) => item.data?.length);
  const bgmData = payload.bgm?.data ? toBuffer(payload.bgm.data) : null;
  if (bgmData?.length) totalBytes += bgmData.length;
  if (totalBytes > MAX_TOTAL_BYTES) throw new Error("Render payload is too large");
  const tempDir = safeTempDirectory(await fs.mkdtemp(path.join(os.tmpdir(), "create-video-fission-")));
  try {
    const segmentFiles = [];
    const segmentProbes = [];
    for (let index = 0; index < normalizedSegments.length; index += 1) {
      const file = path.join(tempDir, `segment-${index}.mp4`);
      await fs.writeFile(file, normalizedSegments[index].data);
      segmentFiles.push(file);
      segmentProbes.push(await probeMedia(file));
    }
    const voiceoverFiles = [];
    for (let index = 0; index < voiceovers.length; index += 1) {
      const file = path.join(tempDir, `voice-${index}.mp3`);
      await fs.writeFile(file, voiceovers[index].data);
      voiceoverFiles.push(file);
    }
    let bgmFile = "";
    if (bgmData?.length) {
      bgmFile = path.join(tempDir, "bgm.mp3");
      await fs.writeFile(bgmFile, bgmData);
    }
    const durationWithoutEndCard = normalizedSegments.reduce((sum, segment) => sum + segment.durationSec, 0);
    const endCardEnabled = Boolean(payload.endCardEnabled);
    const endCardDuration = endCardEnabled ? 2 : 0;
    const transitionLoss = 0;
    const totalDuration = Math.max(0.1, durationWithoutEndCard + endCardDuration);
    let ass = String(payload.ass || "");
    if (payload.aigcDisclosure) ass = appendAigcDisclosure(ass, Math.max(0, durationWithoutEndCard + endCardDuration) * 1000);
    if (endCardEnabled) ass = appendEndCardCue(ass, Math.max(0, durationWithoutEndCard - transitionLoss) * 1000, payload.endCardText);
    if (ass) await fs.writeFile(path.join(tempDir, "subtitles.ass"), ass, "utf8");

    const args = ["-y"];
    for (const file of segmentFiles) args.push("-i", file);
    let inputIndex = segmentFiles.length;
    const endCardIndex = inputIndex;
    if (endCardEnabled) {
      args.push("-f", "lavfi", "-i", `color=c=0x0c0a09:s=${width}x${height}:r=${fps}:d=${endCardDuration}`);
      inputIndex += 1;
    }
    const silentIndex = inputIndex;
    args.push("-f", "lavfi", "-i", "anullsrc=channel_layout=stereo:sample_rate=48000");
    inputIndex += 1;
    const roomToneIndex = inputIndex;
    args.push("-f", "lavfi", "-i", "anoisesrc=colour=brown:r=48000:amplitude=0.008");
    inputIndex += 1;
    let bgmIndex = -1;
    if (bgmFile) {
      bgmIndex = inputIndex;
      args.push("-stream_loop", "-1", "-i", bgmFile);
      inputIndex += 1;
    }
    const voiceIndices = [];
    for (const file of voiceoverFiles) {
      voiceIndices.push(inputIndex);
      args.push("-i", file);
      inputIndex += 1;
    }

    const filters = [];
    normalizedSegments.forEach((segment, index) => {
      const followedByVideo = index < normalizedSegments.length - 1 || endCardEnabled;
      const targetDuration = segment.durationSec + (ffmpegInfo.supportsXfade && transition !== "none" && followedByVideo ? XFADE_SECONDS : 0);
      const availableDuration = Math.max(0.08, Math.min(segment.sourceDurationSec, segment.durationSec));
      const fillDuration = Math.max(0, targetDuration - availableDuration);
      let motion = "";
      if (!ffmpegInfo.supportsXfade && transition === "fade") {
        motion = `,fade=t=in:st=0:d=0.15,fade=t=out:st=${Math.max(0, targetDuration - 0.15).toFixed(3)}:d=0.15`;
      } else if (!ffmpegInfo.supportsXfade && transition === "slide-left") {
        motion = `,crop=w='iw*0.94':h='ih':x='(iw-ow)*t/${Math.max(0.2, targetDuration).toFixed(3)}':y=0,scale=${width}:${height}`;
      } else if (!ffmpegInfo.supportsXfade && transition === "zoom") {
        motion = `,zoompan=z='min(zoom+0.0015,1.08)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=1:s=${width}x${height}:fps=${fps}`;
      }
      const fill = fillDuration > 0.01 ? `,tpad=stop_mode=clone:stop_duration=${fillDuration.toFixed(3)}:stop=1` : "";
      filters.push(`[${index}:v]trim=start=${segment.startSec.toFixed(3)}:duration=${availableDuration.toFixed(3)},setpts=PTS-STARTPTS,scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},setsar=1,fps=${fps}${fill}${motion}[v${index}]`);
    });
    if (endCardEnabled) filters.push(`[${endCardIndex}:v]trim=duration=${endCardDuration},setpts=PTS-STARTPTS[v${normalizedSegments.length}]`);
    filters.push(buildXfadeGraph(normalizedSegments.map((segment) => segment.durationSec), transition, endCardEnabled));
    filters.push(ass ? "[vbase]ass=subtitles.ass[vout]" : "[vbase]null[vout]");

    const baseLabels = [];
    filters.push(`[${silentIndex}:a]atrim=duration=${totalDuration.toFixed(3)},asetpts=PTS-STARTPTS[asilent]`);
    baseLabels.push("asilent");
    filters.push(`[${roomToneIndex}:a]atrim=duration=${totalDuration.toFixed(3)},lowpass=f=400,aformat=sample_rates=48000:channel_layouts=stereo,asetpts=PTS-STARTPTS[aroom]`);
    baseLabels.push("aroom");
    const sourceLabels = [];
    normalizedSegments.forEach((segment, index) => {
      if (!segmentProbes[index].hasAudio) return;
      const label = `asrc${index}`;
      const delayMs = Math.round(normalizedSegments.slice(0, index).reduce((sum, item) => sum + item.durationSec, 0) * 1000);
      filters.push(`[${index}:a]atrim=start=${segment.startSec.toFixed(3)}:duration=${segment.durationSec.toFixed(3)},asetpts=PTS-STARTPTS,adelay=${delayMs}|${delayMs}[${label}]`);
      sourceLabels.push(label);
    });
    let bgmLabel = "";
    if (bgmIndex >= 0) {
      const vo = Math.max(0, Math.min(1, Number(payload.bgm?.volume) || 0.18));
      const fadeIn = Math.max(0, Number(payload.bgm?.fadeInSec) || 0);
      const fadeOut = Math.max(0, Number(payload.bgm?.fadeOutSec) || 0);
      const fadeOutStart = Math.max(0, totalDuration - fadeOut);
      filters.push(`[${bgmIndex}:a]atrim=duration=${totalDuration.toFixed(3)},asetpts=PTS-STARTPTS,volume=${vo.toFixed(3)},afade=t=in:st=0:d=${fadeIn.toFixed(3)},afade=t=out:st=${fadeOutStart.toFixed(3)}:d=${fadeOut.toFixed(3)}[abgm]`);
      bgmLabel = "abgm";
    }
    const voiceLabels = [];
    voiceovers.forEach((voiceover, index) => {
      const label = `avo${index}`;
      filters.push(`[${voiceIndices[index]}:a]adelay=${Math.round(voiceover.startMs)}|${Math.round(voiceover.startMs)},apad,atrim=duration=${totalDuration.toFixed(3)},asetpts=PTS-STARTPTS[${label}]`);
      voiceLabels.push(label);
    });
    const finalLabels = [...baseLabels, ...sourceLabels];
    if (voiceLabels.length && bgmLabel) {
      const voiceInput = voiceLabels.map((label) => `[${label}]`).join("");
      if (voiceLabels.length === 1) {
        filters.push(`${voiceInput}asplit=2[avoicebus][avoiceside]`);
      } else {
        filters.push(`${voiceInput}amix=inputs=${voiceLabels.length}:duration=longest,asplit=2[avoicebus][avoiceside]`);
      }
      filters.push(`[${bgmLabel}][avoiceside]sidechaincompress=threshold=0.03:ratio=8:attack=20:release=400[abgmduck]`);
      finalLabels.push("abgmduck", "avoicebus");
    } else {
      if (bgmLabel) finalLabels.push(bgmLabel);
      finalLabels.push(...voiceLabels);
    }
    filters.push(`${finalLabels.map((label) => `[${label}]`).join("")}amix=inputs=${finalLabels.length}:duration=longest,alimiter=limit=0.95[aout]`);

    const outputFile = path.join(tempDir, "output.mp4");
    args.push(
      "-filter_complex", filters.join(";"),
      "-map", "[vout]",
      "-map", "[aout]",
      "-t", totalDuration.toFixed(3),
      "-r", String(fps),
      "-c:v", "libx264",
      "-preset", "medium",
      "-crf", "20",
      "-pix_fmt", "yuv420p",
      "-c:a", "aac",
      "-b:a", "160k",
      "-movflags", "+faststart",
      outputFile,
    );
    await run(ffmpeg, args, { cwd: tempDir });
    const output = await fs.readFile(outputFile);
    const probe = await probeMedia(outputFile);
    return {
      data: output,
      mimeType: "video/mp4",
      filename: payload.filename || "video-fission.mp4",
      durationMs: Math.round(probe.duration * 1000),
      width: probe.width,
      height: probe.height,
      bytes: output.length,
    };
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true });
  }
}

module.exports = { renderVideoFission, probeMedia, safeTempDirectory };










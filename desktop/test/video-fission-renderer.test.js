const assert = require("node:assert/strict");
const { execFile } = require("node:child_process");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { promisify } = require("node:util");
const ffmpeg = require("@ffmpeg-installer/ffmpeg").path;
const { probeMedia, renderVideoFission } = require("../src/video-fission-renderer");

const execFileAsync = promisify(execFile);

test("renderVideoFission creates a readable MP4 with subtitles", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "create-video-fission-test-"));
  try {
    const red = path.join(root, "red.mp4");
    const blue = path.join(root, "blue.mp4");
    await execFileAsync(ffmpeg, ["-y", "-f", "lavfi", "-i", "color=c=red:s=320x568:r=24:d=1", "-pix_fmt", "yuv420p", "-c:v", "libx264", red], { windowsHide: true });
    await execFileAsync(ffmpeg, ["-y", "-f", "lavfi", "-i", "color=c=blue:s=320x568:r=24:d=1", "-pix_fmt", "yuv420p", "-c:v", "libx264", blue], { windowsHide: true });
    const [redData, blueData] = await Promise.all([fs.readFile(red), fs.readFile(blue)]);
    const result = await renderVideoFission({
      width: 360,
      height: 640,
      fps: 24,
      transition: "fade",
      endCardEnabled: false,
      aigcDisclosure: true,
      segments: [
        { data: redData, startSec: 0, durationSec: 1 },
        { data: blueData, startSec: 0, durationSec: 1 },
      ],
      ass: [
        "[Script Info]",
        "ScriptType: v4.00+",
        "PlayResX: 360",
        "PlayResY: 640",
        "",
        "[V4+ Styles]",
        "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
        "Style: Bold,Microsoft YaHei,24,&H00FFFFFF,&H000000FF,&H00101010,&H66000000,-1,0,0,0,100,100,0,0,1,3,1,2,10,10,20,1",
        "",
        "[Events]",
        "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
        "Dialogue: 0,0:00:00.00,0:00:01.80,Bold,,0,0,0,,测试字幕",
        "",
      ].join("\n"),
    });
    assert.equal(result.mimeType, "video/mp4");
    assert.ok(result.data.length > 1000);
    const output = path.join(root, "output.mp4");
    await fs.writeFile(output, result.data);
    const probe = await probeMedia(output);
    assert.equal(probe.width, 360);
    assert.equal(probe.height, 640);
    assert.ok(probe.duration > 1.5);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});


test("renderVideoFission mixes voiceover and ducks BGM", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "create-video-fission-audio-test-"));
  try {
    const video = path.join(root, "video.mp4");
    const voice = path.join(root, "voice.mp3");
    const bgm = path.join(root, "bgm.mp3");
    await execFileAsync(ffmpeg, ["-y", "-f", "lavfi", "-i", "color=c=green:s=320x568:r=24:d=1", "-pix_fmt", "yuv420p", "-c:v", "libx264", video], { windowsHide: true });
    await execFileAsync(ffmpeg, ["-y", "-f", "lavfi", "-i", "sine=frequency=500:duration=0.6", "-c:a", "libmp3lame", voice], { windowsHide: true });
    await execFileAsync(ffmpeg, ["-y", "-f", "lavfi", "-i", "sine=frequency=180:duration=1", "-c:a", "libmp3lame", bgm], { windowsHide: true });
    const [videoData, voiceData, bgmData] = await Promise.all([fs.readFile(video), fs.readFile(voice), fs.readFile(bgm)]);
    const result = await renderVideoFission({
      width: 360,
      height: 640,
      fps: 24,
      transition: "none",
      endCardEnabled: false,
      aigcDisclosure: false,
      segments: [{ data: videoData, startSec: 0, durationSec: 1 }],
      voiceovers: [{ data: voiceData, startMs: 100 }],
      bgm: { data: bgmData, volume: 0.2, fadeInSec: 0.1, fadeOutSec: 0.1 },
    });
    assert.ok(result.data.length > 1000);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("renderVideoFission freezes short clips to the planned slot and preserves xfade duration", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "create-video-fission-fill-test-"));
  try {
    const red = path.join(root, "short-red.mp4");
    const blue = path.join(root, "short-blue.mp4");
    await execFileAsync(ffmpeg, ["-y", "-f", "lavfi", "-i", "color=c=red:s=320x568:r=24:d=0.3", "-pix_fmt", "yuv420p", "-c:v", "libx264", red], { windowsHide: true });
    await execFileAsync(ffmpeg, ["-y", "-f", "lavfi", "-i", "color=c=blue:s=320x568:r=24:d=0.3", "-pix_fmt", "yuv420p", "-c:v", "libx264", blue], { windowsHide: true });
    const [redData, blueData] = await Promise.all([fs.readFile(red), fs.readFile(blue)]);
    const result = await renderVideoFission({
      width: 360,
      height: 640,
      fps: 24,
      transition: "fade",
      endCardEnabled: false,
      aigcDisclosure: false,
      segments: [
        { data: redData, startSec: 0, durationSec: 1, sourceDurationSec: 0.3 },
        { data: blueData, startSec: 0, durationSec: 1, sourceDurationSec: 0.3 },
      ],
    });
    assert.ok(result.durationMs >= 1800);
    assert.ok(result.data.length > 1000);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

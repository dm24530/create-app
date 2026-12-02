const assert = require("node:assert/strict");
const { execFile } = require("node:child_process");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { promisify } = require("node:util");
const ffmpeg = require("@ffmpeg-installer/ffmpeg").path;
const { processVoiceAudio } = require("../src/voice-processor");

const execFileAsync = promisify(execFile);

test("processVoiceAudio applies local pitch, speed and EQ settings", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "create-voice-processor-test-"));
  try {
    const input = path.join(root, "tone.wav");
    await execFileAsync(ffmpeg, ["-y", "-f", "lavfi", "-i", "sine=frequency=220:duration=1", "-ar", "48000", input], { windowsHide: true });
    const data = await fs.readFile(input);
    const result = await processVoiceAudio({ data, mimeType: "audio/wav", pitchSemitones: 2, speedFactor: 1.1, bassDb: 1.5, trebleDb: -1 });
    assert.equal(result.mimeType, "audio/mpeg");
    assert.ok(result.data.length > 1000);
    assert.ok(result.durationMs > 700 && result.durationMs < 1300);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { listPackage, statFile } = require("@electron/asar");
const { FuseV1Options, getCurrentFuseWire } = require("@electron/fuses");

(async () => {
  const appRoot = process.argv[2] ? path.resolve(process.argv[2]) : path.resolve(__dirname, "..", "release", "win-unpacked");
  const exe = path.join(appRoot, "Create.exe");
  const resources = path.join(appRoot, "resources");
  const archive = path.join(resources, "app.asar");
  const files = listPackage(archive, { isPack: false }).map((file) => file.replace(/\\/g, "/"));
  for (const entry of ["web-dist/index.html", "src/main.js", "src/preload.js"]) {
    assert.ok(files.includes(`/${entry}`), `Missing ${entry} in ASAR`);
    assert.ok(!statFile(archive, path.normalize(entry)).unpacked, `${entry} must be stored inside the archive`);
  }
  assert.equal(fs.existsSync(path.join(resources, "web-dist")), false, "Renderer assets must not be unpacked");
  assert.ok(!files.some((file) => file.endsWith(".map")), "Source maps must not ship");

  const fuses = await getCurrentFuseWire(exe);
  const enabled = ["EnableEmbeddedAsarIntegrityValidation", "OnlyLoadAppFromAsar"];
  const disabled = ["RunAsNode", "EnableNodeOptionsEnvironmentVariable", "EnableNodeCliInspectArguments", "GrantFileProtocolExtraPrivileges"];
  for (const name of enabled) assert.equal(fuses[FuseV1Options[name]], 49, `${name} must be enabled`);
  for (const name of disabled) assert.equal(fuses[FuseV1Options[name]], 48, `${name} must be disabled`);

  const userData = fs.mkdtempSync(path.join(os.tmpdir(), "create-packaged-smoke-"));
  const env = { ...process.env, CREATE_CANVAS_PACKAGED_SMOKE: "1", CREATE_CANVAS_USER_DATA_PATH: userData };
  delete env.ELECTRON_RUN_AS_NODE;
  const child = spawn(exe, [], { cwd: appRoot, env, stdio: "inherit", windowsHide: true });
  const timeout = setTimeout(() => child.kill(), 45000);
  try {
    const code = await new Promise((resolve, reject) => {
      child.once("error", reject);
      child.once("exit", resolve);
    });
    assert.equal(code, 0, "Packaged app did not start successfully");
    assert.ok(fs.existsSync(path.join(userData, "packaged-smoke-ok")), "Packaged app did not render the expected UI");
  } finally {
    clearTimeout(timeout);
  }
  console.log("PACKAGED_SMOKE_OK");
})().catch((error) => { console.error(error); process.exitCode = 1; });

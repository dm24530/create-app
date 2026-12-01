const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.resolve(__dirname, "..", "..");
const desktop = require("../package.json");
const source = (file) => readFileSync(path.join(root, file), "utf8");

test("release packages only staged app code inside an integrity-checked ASAR", () => {
  assert.equal(desktop.build.asar, true);
  assert.equal(desktop.build.extraResources, undefined);
  for (const [from, to] of [[".packaging-src", "src"], [".packaging-web-dist", "web-dist"]]) {
    assert.deepEqual(desktop.build.files.find((entry) => entry.from === from), {
      from, to, filter: ["**/*", "!**/*.map"],
    });
    assert.ok(source(".gitignore").includes(`desktop/${from}/`));
  }
  assert.ok(!desktop.build.files.includes("src/**/*"));
  assert.deepEqual(desktop.build.electronFuses, {
    runAsNode: false,
    enableNodeOptionsEnvironmentVariable: false,
    enableNodeCliInspectArguments: false,
    enableEmbeddedAsarIntegrityValidation: true,
    onlyLoadAppFromAsar: true,
    grantFileProtocolExtraPrivileges: false,
  });
  const main = source("desktop/src/main.js");
  assert.match(main, /if \(app\.isPackaged\) return path\.join\(app\.getAppPath\(\), "web-dist"\)/);
  assert.match(main, /return app\.isPackaged \? "" : .*CREATE_CANVAS_DEV_URL/);
});

test("desktop distribution alone activates renderer obfuscation without source maps", () => {
  const vite = source("web/vite.config.ts");
  assert.match(vite, /command === "build" && mode === "desktop" \? \[strictProductionScriptCsp\(\), obfuscateDesktopChunks\(\)\]/);
  assert.match(vite, /sourcemap:\s*false/);
  for (const config of [vite, source("scripts/stage-desktop-web.mjs")]) {
    assert.match(config, /stringArrayEncoding:\s*\["rc4"\]/);
    assert.match(config, /controlFlowFlattening:\s*true/);
    assert.match(config, /selfDefending:\s*true/);
    assert.match(config, /sourceMap:\s*false/);
  }
});

test("all electron-builder scripts stage the protected code and CI installs the staging dependency", () => {
  const packageScripts = Object.values(desktop.scripts).filter((script) => script.includes("electron-builder "));
  assert.ok(packageScripts.length >= 7);
  for (const script of packageScripts) assert.match(script, /^node \.\.\/scripts\/stage-desktop-web\.mjs && electron-builder /);
  const workflow = source(".github/workflows/create-canvas-app.yml");
  for (const job of ["windows", "macos"]) {
    assert.match(workflow.split(`\n  package-${job}:`)[1].split(/\n  [\w-]+:/)[0], /working-directory: web\s+run: npm ci /);
  }
});

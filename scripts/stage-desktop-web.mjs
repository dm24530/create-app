import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const desktopRoot = path.resolve(scriptDir, "..", "desktop");
const source = path.resolve(desktopRoot, "..", "web", "dist-desktop");
const stage = path.resolve(desktopRoot, ".packaging-web-dist");
const sourceStage = path.resolve(desktopRoot, ".packaging-src");
const allowedParent = fs.realpathSync(desktopRoot);
for (const [candidate, name] of [[stage, ".packaging-web-dist"], [sourceStage, ".packaging-src"]]) {
  if (path.dirname(candidate) !== desktopRoot || path.basename(candidate) !== name) {
    throw new Error(`Unsafe packaging stage path: ${candidate}`);
  }
  const entry = fs.lstatSync(candidate, { throwIfNoEntry: false });
  if (entry && (!entry.isDirectory() || entry.isSymbolicLink() || fs.realpathSync(candidate) !== path.join(allowedParent, name))) {
    throw new Error(`Packaging stage must be a normal directory: ${candidate}`);
  }
}
const desktopSource = path.resolve(desktopRoot, "src");
const webRequire = createRequire(path.resolve(desktopRoot, "..", "web", "package.json"));
const JavaScriptObfuscator = webRequire("javascript-obfuscator");
if (!fs.existsSync(path.join(desktopSource, "main.js"))) throw new Error(`Desktop source is missing at ${desktopSource}`);
if (!fs.existsSync(path.join(source, "index.html"))) {
  throw new Error(`Desktop web build is missing at ${source}; run npm --prefix web run build:desktop first.`);
}
fs.rmSync(stage, { recursive: true, force: true });
fs.cpSync(source, stage, { recursive: true, filter: (file) => !file.endsWith(".map") });
console.log(`Staged desktop web assets: ${source} -> ${stage}`);

// Generated release copy only: never obfuscate or overwrite the readable desktop/src source.
fs.rmSync(sourceStage, { recursive: true, force: true });
fs.cpSync(desktopSource, sourceStage, { recursive: true, filter: (file) => !file.endsWith(".map") });
let obfuscatedFiles = 0;
function obfuscateTree(directory) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) obfuscateTree(file);
    else if (entry.isFile() && entry.name.endsWith(".js")) {
      const input = fs.readFileSync(file, "utf8");
      const output = JavaScriptObfuscator.obfuscate(input, {
        target: "node",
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
      fs.writeFileSync(file, output, "utf8");
      obfuscatedFiles += 1;
    }
  }
}
obfuscateTree(sourceStage);
console.log(`Obfuscated ${obfuscatedFiles} Electron source files: ${desktopSource} -> ${sourceStage}`);

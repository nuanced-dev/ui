import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import { copyFile, mkdir, readFile, rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { buildStyles } from "./styles.mjs";
import { buildNotices } from "./notices.mjs";

process.chdir(fileURLToPath(new URL("../", import.meta.url)));
await rm("dist", { force: true, recursive: true });
await mkdir("dist/assets", { recursive: true });
execFileSync(process.execPath, ["node_modules/typescript/bin/tsc", "--project", "tsconfig.json"], { stdio: "inherit" });

const { metafile } = await build({
  entryPoints: ["src/index.ts"],
  outfile: "dist/index.js",
  platform: "browser",
  target: "es2022",
  format: "esm",
  bundle: true,
  packages: "external",
  loader: { ".svg": "dataurl", ".png": "dataurl" },
  legalComments: "eof",
  metafile: true,
});
for (const file of Object.keys(metafile.inputs)) {
  if (!file.startsWith("src/")) throw new Error(`Unexpected library input: ${file}`);
}
const { dependencies, peerDependencies } = JSON.parse(await readFile("package.json", "utf8"));
const declared = Object.keys({ ...dependencies, ...peerDependencies });
const { inputs, imports } = metafile.outputs["dist/index.js"];
for (const { path, external } of imports) {
  if (!external || !declared.some(pkg => path === pkg || path.startsWith(pkg + "/"))) {
    throw new Error(`Undeclared library import: ${path}`);
  }
}
for (const source of [
  "docs/HomeThreads.tsx", "docs/Priorities.tsx", "docs/FileEditor.tsx", "docs/Editor.tsx",
  "docs/mountFileEditor.tsx", "docs/markdownEditor.ts", "docs/suggestionsEditor.ts", "docs/diagramRendering.ts",
  "assets/favicon-48.png", "assets/mark-gradient-flat.svg", "docs/DocumentFooter.tsx",
  "docs/HomeSplit.tsx", "docs/SettingsLayout.tsx", "thread/features/chat/components/ChatComposer.tsx",
  "thread/features/chat/homeView.ts", "thread/features/chat/useTranscriptScroll.ts",
  "thread/features/localThread/LocalThreadPane.tsx", "detent/ui/CommandButton.tsx", "docs/Suggestions.tsx",
]) {
  if (!inputs[`src/${source}`]?.bytesInOutput) throw new Error(`Missing implementation: ${source}`);
}
await buildStyles();
await buildNotices();
await copyFile("src/detent/dimensions.css", "dist/dimensions.css");
await copyFile("src/assets/mark-gradient-flat.svg", "dist/assets/mark-gradient-flat.svg");
await copyFile("src/assets/favicon-48.png", "dist/assets/favicon-48.png");
console.log(`Built UI from ${Object.keys(inputs).length} source modules.`);

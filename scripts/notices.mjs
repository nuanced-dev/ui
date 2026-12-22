import { readFile, readdir, writeFile } from "node:fs/promises";

const read = path => readFile(path, "utf8");
const notice = /^(?:licen[cs]e|notice|copying)(?:-mpl)?(?:\.(?:md|txt))?$/i;
const accepted = new Set([
  "MIT", "ISC", "Apache-2.0", "BSD-3-Clause", "0BSD", "Unlicense",
  "(MPL-2.0 OR Apache-2.0)", "EPL-2.0 OR GPL-3.0-or-later",
]);

// Review embedded code again on updates, including dependencies absent from npm's graph.
const reviewed = {
  "mermaid@12.4.1": ["fastdom@1.0.12", "js-yaml@4.3.2"],
  "@mermaid-js/parser@2.0.1": [
    "@chevrotain/gast@13.2.0", "@chevrotain/regexp-to-ast@13.2.0", "@chevrotain/utils@13.2.0",
    "chevrotain@13.2.0", "chevrotain-allstar@0.5.0", "langium@4.4.0", "lodash-es@4.18.1",
    "path-browserify@1.0.1", "vscode-jsonrpc@9.0.3", "vscode-languageserver-protocol@3.18.4",
    "vscode-languageserver-textdocument@1.0.15", "vscode-languageserver-types@3.18.4",
  ],
};
const headers = {
  "layout-base@2.0.1": ["layout-base.js", /\/\* Below singular value decomposition[\s\S]*?\*\/\s*\/\*\s+Apache License[\s\S]*?\*\//g, 1],
  "layout-base@1.0.2": ["layout-base.js", /Copyright: i-Vis Research Group, Bilkent University, 2007 - present/g, 2],
  "vfile@6.0.3": ["lib/minpath.browser.js", /^(?:\/\/[^\n]*\n)+/g, 1],
  "cytoscape@3.35.1": ["dist/cytoscape.esm.mjs", /\/\*![\s\S]*?\*\//g, 4],
  "dompurify@3.5.0": ["dist/purify.es.mjs", /\/\*![\s\S]*?\*\//g, 2],
  "lodash-es@4.18.1": ["lodash.js", /\/\*\*\s+\* @license[\s\S]*?\*\//g, 1],
  "elkjs@0.12.2": ["lib/elk.bundled.js", /\/\*+\s+\* Copyright \(c\) \d+ Kiel University[\s\S]*?\*\//g, 2],
};

export async function buildNotices() {
  const { packages } = JSON.parse(await read("package-lock.json"));
  const supplement = await read("THIRD_PARTY_NOTICES.md");
  const index = new Map();
  const texts = [supplement];
  for (const [path, pkg] of Object.entries(packages)) {
    if (!path || (pkg.dev && path !== "node_modules/tailwindcss")) continue;
    const { name, version } = JSON.parse(await read(`${path}/package.json`));
    const key = `${name}@${version}`;
    if (pkg.version !== version || !path.endsWith(`node_modules/${name}`)) throw new Error(`Lock mismatch for ${path}`);
    if (index.has(key)) continue;
    const license = pkg.license ?? (key === "khroma@2.1.0" ? "MIT" : undefined);
    if (!accepted.has(license)) throw new Error(`Review license of ${key}`);
    const files = (await readdir(path)).filter(file => notice.test(file)).sort();
    if (!files.length && !supplement.includes("`" + key + "`")) throw new Error(`Missing license text for ${key}`);
    const section = [`===== ${key} (${license}) =====`];
    for (const file of files) {
      const text = (await read(`${path}/${file}`)).trim();
      if (!text || text.includes("\0") || text.includes("\ufffd")) throw new Error(`Check ${path}/${file}`);
      section.push(text);
    }
    if (!files.length) section.push("See THIRD_PARTY_NOTICES.md above.");
    if (headers[key]) {
      const [file, pattern, count] = headers[key];
      const matches = (await read(`${path}/${file}`)).match(pattern) ?? [];
      if (matches.length !== count) throw new Error(`Check embedded licenses in ${key}`);
      section.push(...new Set(matches));
    }
    index.set(key, { name, version, license, notices: files.length ? files : ["THIRD_PARTY_NOTICES.md"], embedded: reviewed[key] });
    texts.push(section.join("\n\n"));
  }
  for (const key of [...Object.keys(headers), ...Object.keys(reviewed)]) {
    if (!index.has(key)) throw new Error(`Review vendor notices after replacing ${key}`);
    for (const embedded of reviewed[key] ?? []) {
      if (!index.has(embedded) && !supplement.includes(`[${embedded}]`)) throw new Error(`Missing notice for ${embedded}`);
    }
  }
  await writeFile("dist/licenses.json", JSON.stringify([...index.values()], null, 2) + "\n");
  await writeFile("dist/THIRD_PARTY_NOTICES.txt", texts.join("\n\n") + "\n");
  console.log(`Verified notices for ${index.size} package versions.`);
}

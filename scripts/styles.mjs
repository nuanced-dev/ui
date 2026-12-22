import tailwind from "@tailwindcss/postcss";
import { readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import postcss from "postcss";

const scope = ".nuanced-thread-ui";
const dark = `${scope}[data-theme="dark"]`;
const pixels = value => value.replace(/(\d*\.?\d+)rem\b/g, (_, n) => `${Number(n) * 16}px`);

function prefix(selector, root) {
  if (selector.startsWith(scope)) return selector;
  if (/^(:root|:host)(?![\w-])/.test(selector)) return selector.replace(/^(:root|:host)/, root);
  if (/^(html|body)(?![\w-])/.test(selector)) {
    return selector.replace(/^(html|body)/, `${root}:not(${scope}-floating)`);
  }
  return `${root} ${selector}`;
}

// Keep the thread's 16px scale independent of the document's base size.
// Nested selectors inherit the prefix of their nearest parent rule.
function scopeThread(root) {
  const media = new Set();
  root.walkAtRules(rule => {
    if (rule.name === "media" || rule.name === "container") rule.params = pixels(rule.params);
    if (rule.name === "media" && /^\(?\s*prefers-color-scheme:\s*dark\s*\)?$/.test(rule.params)) media.add(rule);
  });
  root.walkRules(rule => {
    let theme = scope;
    for (let parent = rule.parent; parent; parent = parent.parent) {
      if (parent.type === "rule" || /keyframes$/.test(parent.name)) return;
      if (media.has(parent)) theme = dark;
    }
    rule.selectors = [...new Set(rule.selectors.map(selector => prefix(selector.trim(), theme)))];
  });
  root.walkDecls(decl => { decl.value = pixels(decl.value); });
  for (const rule of media) rule.replaceWith(...rule.nodes);
  return root.toString();
}

async function compile(file) {
  const from = resolve(file);
  const result = await postcss([tailwind({ base: dirname(from), optimize: false })])
    .process(await readFile(from, "utf8"), { from, map: false });
  if (result.warnings().length) throw new Error(result.warnings().join("\n"));
  return result.root;
}

async function sheets(...names) {
  return (await Promise.all(names.map(name => readFile(`src/docs/${name}.css`, "utf8")))).join("\n");
}

export async function buildStyles() {
  const thread = scopeThread(await compile("src/thread/styles.css"));
  const detent = await compile("src/docs/detent.css");
  const docs = await sheets("style", "style-panels", "style-annotations", "style-document", "style-mentions",
    "style-detent", "style-tactile", "style-media", "style-home-split", "thread-list");
  const overrides = await sheets("placement", "priorities");
  const full = [
    detent.toString(),
    `@scope (:root) to (${scope}) {\n${docs.replaceAll(":root", ":scope")}\n}`,
    thread,
    overrides,
  ].join("\n");
  await writeFile("dist/thread.css", thread);
  await writeFile("dist/style.css", full);
}

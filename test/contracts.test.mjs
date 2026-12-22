import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { connectHost, createDraftStore, createHomeSelection, localThreadApi } from "@nuanced/ui";

const document = path => readFile(path, "utf8");
const readJSON = async path => JSON.parse(await document(path));

test("host selections, notifications and failures stay scoped", async () => {
  const calls = [];
  const listeners = new Set();
  const bridge = {
    onChange: listener => { listeners.add(listener); return () => listeners.delete(listener); },
    async request(input) {
      calls.push(input);
      return { ok: false, error: "Unsupported operation" };
    },
  };
  const a = connectHost(bridge);
  const b = connectHost(bridge, { selection: createHomeSelection() });
  const target = { workspaceId: "one", threadId: "two" };
  a.selectThread(target);
  assert.deepEqual(a.selection.current(), target);
  assert.equal(b.selection.current(), undefined);
  let updates = 0;
  const unsubscribe = a.subscribe(() => { updates++; });
  for (const scope of ["home", "app", "other"]) for (const listener of listeners) listener({ scope });
  assert.equal(updates, 2);
  unsubscribe();
  assert.equal(listeners.size, 0);
  await assert.rejects(a.read({ target }), /Unsupported operation/);
  assert.deepEqual(calls, [{ op: "home-thread", target }]);
});

test("draft stores isolate attachments and restore only text via explicit storage", () => {
  const data = new Map();
  const storage = { getItem: key => data.get(key), setItem: (key, text) => data.set(key, text) };
  const first = createDraftStore(storage, "drafts");
  const attachment = { name: "example.txt", data: new Uint8Array([97]) };
  first.write("__proto__", { text: "Test", images: [], files: [attachment] });
  assert.equal(first.read("__proto__").files[0], attachment);
  assert.deepEqual(JSON.parse(data.get("drafts")), { ["__proto__"]: "Test" });
  assert.deepEqual(createDraftStore(storage, "drafts").read("__proto__"), { text: "Test", images: [], files: [] });
  assert.equal(createDraftStore().read("__proto__"), undefined);
  first.write("__proto__", { text: "", images: [], files: [] });
  assert.equal(first.read("__proto__"), undefined);
  data.set("drafts", "malformed");
  assert.equal(createDraftStore(storage, "drafts").read("test"), undefined);
});

test("the local thread adapter maps message, approval, answer and stop actions", async () => {
  const target = { workspaceId: "project", threadId: "work" };
  const actions = [];
  const api = localThreadApi({
    shown: () => target, composing: () => undefined,
    run: async action => { actions.push(action); return {}; },
  }, {});
  await api.sendMessage({ ...target, message: "Question" });
  await api.respondToApproval({ requestId: "one", response: { decision: "decline" } });
  const answers = { choice: { answers: ["Option"] } };
  await api.respondToUserInput({ requestId: "two", answers });
  await api.cancelStream();
  assert.deepEqual(actions, [
    { action: "send", target, message: "Question" },
    { action: "approval", target, requestId: "one", response: { decision: "decline" } },
    { action: "input", target, requestId: "two", answers },
    { action: "cancel", target },
  ]);
  await assert.rejects(api.copyText("text"), /unavailable/);
  await assert.rejects(api.openPreviewExternal({ url: "https://example.org/" }), /unavailable/);
});

test("the lock, notices, styles and assets match the public package", async () => {
  const pkg = await readJSON("package.json");
  assert.equal(pkg.private, true);
  const { packages } = await readJSON("package-lock.json");
  const notices = await readJSON("dist/licenses.json");
  const text = await document("dist/THIRD_PARTY_NOTICES.txt");
  for (const [path, entry] of Object.entries(packages)) {
    if (!path) continue;
    assert.equal(new URL(entry.resolved).origin, "https://registry.npmjs.org");
    assert.match(entry.integrity, /^sha512-[A-Za-z0-9+/]+=*$/);
    if (entry.dev && path !== "node_modules/tailwindcss") continue;
    const name = path.split("node_modules/").at(-1);
    assert(notices.some(record => record.name === name && record.version === entry.version));
    assert(text.includes(`===== ${name}@${entry.version} (`));
  }
  for (const attribution of ["2026 Detent", "Joyent", "JamaJS", "Kissaniemi", "WorkOS", "2021 uiw", "Anton Korzunov", "Wilson Page", "TypeFox", "Kiel University",
    "Underscore.js", "Cure53", "Ralf S. Engelschall", "Gaetan Renaudeau", "jQuery events", "Koen Bok"]) {
    assert(text.includes(attribution), `Missing attribution for ${attribution}`);
  }
  for (const name of ["style.css", "dimensions.css", "thread.css"]) {
    const css = await document(pkg.exports[`./${name}`]);
    assert.doesNotMatch(css, /@(?:import|source|tailwind|theme|apply)\b/);
    assert.doesNotMatch(css, /url\(\s*['"]?(?:https?:|\/\/|file:)/);
  }
  for (const asset of ["favicon-48.png", "mark-gradient-flat.svg"]) {
    const hash = async file => createHash("sha256").update(await readFile(file)).digest("hex");
    assert.equal(await hash("src/assets/" + asset), await hash("dist/assets/" + asset));
  }
});

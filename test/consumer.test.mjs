import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { chromium } from "playwright-core";
import { externalConsumer } from "./package.mjs";
import { checkReview } from "./review.mjs";
import { checkHomeView } from "./home-view.mjs";

async function openConsumer(t, dir, { diagrams = false, view = false } = {}) {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, headless: true });
  t.after(() => browser.close());
  const context = await browser.newContext({ viewport: { width: 1280, height: 840 }, serviceWorkers: "block" });
  const nonce = randomBytes(16).toString("base64");
  const errors = [];
  // Only the isolated diagram test allows Mermaid's inline SVG styles.
  const styles = diagrams ? "'unsafe-inline'" : `'nonce-${nonce}'`;
  const policy = `default-src 'none'; script-src 'self'; style-src 'self' ${styles}; img-src 'self' data: blob:; connect-src 'none'; base-uri 'none'`;
  const origin = "https://consumer.test";
  await context.route("**/*", async route => {
    const { origin: site, pathname } = new URL(route.request().url());
    if (site !== origin || !/^\/(?:[A-Za-z0-9_.-]+\.(?:js|css))?$/.test(pathname)) {
      errors.push("Unexpected request to " + site);
      return route.abort();
    }
    if (pathname === "/") {
      return route.fulfill({ contentType: "text/html", headers: { "Content-Security-Policy": policy },
        body: `<!doctype html><html data-theme="dark" ${diagrams ? "data-diagrams" : ""} ${view ? "data-view" : ""}><meta charset="utf-8"><meta name="style-nonce" content="${nonce}">
          <link rel="stylesheet" href="index.css"><div id="root"></div><div id="adapter"></div>
          <script type="module" src="index.js"></script></html>` });
    }
    return route.fulfill({ body: await readFile(join(dir, pathname.slice(1))),
      contentType: pathname.endsWith(".css") ? "text/css" : "text/javascript" });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(6000);
  page.on("pageerror", error => errors.push(error.stack ?? error.message));
  page.on("console", msg => { if (msg.type() === "error") errors.push(msg.text().slice(0, 300)); });
  await page.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", event => console.error("Blocked by CSP", event.violatedDirective));
  });
  await page.goto(origin);
  t.after(() => { assert.deepEqual(errors, []); });
  return page;
}

test("packed UI works from a clean external React application", async t => {
  const dir = await externalConsumer(t);
  const page = await openConsumer(t, dir);
  const composer = page.locator("textarea.composer-textarea");
  await composer.waitFor();
  await page.locator("#adapter .cm-content").waitFor();
  await page.locator(".workspace-content .cm-content").waitFor();
  const layout = await page.evaluate(() => {
    const get = selector => document.querySelector(selector);
    const style = selector => getComputedStyle(get(selector));
    const hostNode = document.createElement("aside");
    document.body.append(hostNode);
    return {
      size: style(".nuanced-thread-ui").fontSize, gap: style(".home-divider").getPropertyValue("--gap-tight").trim(),
      workspace: style(".workspace").display, settings: style(".settings-row").display,
      height: get(".pane-chat").getBoundingClientRect().height, width: get(".pane-chat").getBoundingClientRect().width,
      input: get(".composer-textarea").getBoundingClientRect().height, controls: get(".composer-footer-models").innerText,
      standalone: hostNode.className, css: [...document.styleSheets].map(sheet => sheet.cssRules.length),
    };
  });
  console.log("Consumer geometry", layout);
  assert.equal(layout.size, "16px");
  assert.equal(layout.workspace, "flex");
  assert.equal(layout.gap, "5px");
  assert.equal(layout.settings, "flex");
  assert(layout.height > 500 && layout.width > 400 && layout.input >= 60);
  assert.equal(layout.standalone, "");
  assert(layout.css.every(count => count > 0));

  await t.test("Home sends through its host and respects disabled controls", async () => {
    assert.equal(await composer.getAttribute("placeholder"), "Write a message");
    assert.equal(await page.locator(".home-slot .toolbar").count(), 0);
    assert.equal(await page.locator(".composer-shell button.composer-attach-trigger:visible").count(), 0);
    await page.getByText("Current document").waitFor();
    assert.equal(await page.locator('.composer-shell input[type="file"]').count(), 0);
    assert.equal(await page.locator(".composer-footer-models").innerText(), "Base");
    await page.getByRole("button", { name: "Base", exact: true }).click();
    const menu = page.getByRole("menu");
    await menu.waitFor();
    assert.equal(await menu.evaluate(node => node.closest(".nuanced-thread-ui-floating")?.dataset.theme), "dark");
    await page.keyboard.press("Escape");
    await menu.waitFor({ state: "hidden" });
    await composer.evaluate(node => {
      const data = new DataTransfer();
      data.items.add(new File(["test"], "example.txt", { type: "text/plain" }));
      node.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
      node.dispatchEvent(new DragEvent("drop", { dataTransfer: data, bubbles: true, cancelable: true }));
    });
    await page.getByRole("button", { name: "View result" }).click();
    assert.equal(await page.evaluate(() => fixture.results.artifact), "response");
    await composer.fill("Test request");
    await composer.press("Enter");
    await page.waitForFunction(() => fixture.calls.some(call => call.action?.action === "send"));
    const send = await page.evaluate(() => fixture.calls.find(call => call.action?.action === "send").action);
    assert.equal(send.message, "Test request");
    assert(!send.files && !send.images && !send.skills);
    assert.equal(send.target.threadId, "home");
    await page.evaluate(() => fixture.start());
    await page.getByTestId("cancel-chat").waitFor();
    assert(await composer.isDisabled());
    await page.getByTestId("cancel-chat").click();
    await page.getByTestId("send-chat").waitFor();
    assert(await composer.isEnabled());
  });

  await t.test("revisioned priorities and separate drafts across selections", async () => {
    await composer.fill("Held at Home");
    await page.locator(".priorities > button").click();
    await page.getByRole("checkbox", { name: "Mark done Read draft" }).click();
    await page.getByRole("checkbox", { name: "Reopen Read draft" }).waitFor();
    const update = await page.evaluate(() => fixture.calls.find(call => call.op === "home-priorities").change);
    assert.deepEqual(update, { revision: "r1", changes: [{ action: "complete", id: "a", done: true }] });
    await page.getByRole("button", { name: "Project task", exact: true }).click();
    await page.getByText("Project response").waitFor();
    assert.equal(await page.evaluate(() => fixture.results.open), "project/work");
    assert.equal(await composer.inputValue(), "");
    await composer.fill("Held in project");
    await page.evaluate(() => fixture.back());
    await page.locator(".priorities").waitFor();
    assert.equal(await composer.inputValue(), "Held at Home");
    assert.equal(await page.evaluate(() => localStorage.length + sessionStorage.length), 0);
    assert.equal(await page.locator("aside.nuanced-thread-ui").count(), 0);
  });

  await t.test("late errors cannot displace a newer selection", async () => {
    await page.evaluate(() => fixture.slow());
    await page.waitForFunction(() => fixture.waiting());
    await page.evaluate(() => fixture.resume());
    await page.getByText("Project response").waitFor();
    assert.equal(await composer.inputValue(), "Held in project");
    assert.equal(await page.getByText("Superseded request").count(), 0);
    await page.evaluate(() => fixture.back());
    await page.locator(".priorities").waitFor();
  });

  await t.test("pending questions leave the editor and draft alone until explicitly focused", async () => {
    await composer.fill("Draft");
    await page.evaluate(() => { fixture.view(".workspace-content").focus(); fixture.ask(); });
    const answer = page.getByLabel("Draft label", { exact: true });
    await answer.waitFor();
    assert(await page.evaluate(() => fixture.view(".workspace-content").hasFocus));
    await page.keyboard.press("Escape");
    await composer.focus();
    await composer.press("Enter");
    assert(await answer.evaluate(field => field === document.activeElement));
    await answer.press("Escape");
    assert.equal(await page.evaluate(() => fixture.calls.filter(c => c.action?.action === "input").length), 0);
    await answer.fill("Sample response");
    await answer.press("Enter");
    const first = page.getByRole("button", { name: "Brief", exact: true });
    await first.waitFor();
    assert.equal(await page.getByText("Sample response").count(), 0);
    await composer.focus();
    await composer.press("End");
    await composer.press("s");
    assert.equal(await composer.inputValue(), "Drafts");
    await page.getByRole("button", { name: "Answer question to continue" }).click();
    assert(await first.evaluate(button => button === document.activeElement));
    await page.keyboard.press("ArrowDown");
    assert.equal(await page.evaluate(() => document.activeElement.textContent), "Detailed");
    await page.keyboard.press("Enter");
    await page.getByTestId("chat-inline-disambiguation").waitFor({ state: "hidden" });
    const replies = await page.evaluate(() => fixture.calls.flatMap(c => c.action?.action === "input" ? [c.action] : []));
    assert.equal(replies.length, 1);
    assert.equal(replies[0].requestId, "choice");
    assert.deepEqual(replies[0].answers, { label: { answers: ["Sample response"] }, style: { answers: ["detailed"] } });
    assert.equal(await composer.inputValue(), "Drafts");
    await composer.fill("");
    await page.evaluate(() => fixture.ask(false));
    await answer.waitFor();
    assert(await composer.isDisabled());
    await page.getByTestId("cancel-chat").click();
    await answer.waitFor({ state: "hidden" });
    assert(await composer.isEnabled());
  });

  await t.test("split layout, document controls and settings", async () => {
    const divider = page.getByRole("separator", { name: "Resize Home" });
    assert.equal(await divider.getAttribute("aria-valuenow"), "44");
    await divider.press("End");
    assert.equal(await divider.getAttribute("aria-valuenow"), "69");
    await divider.press("Home");
    assert.equal(await divider.getAttribute("aria-valuenow"), await divider.getAttribute("aria-valuemin"));
    await page.getByRole("button", { name: "Open full document" }).click();
    await page.getByRole("button", { name: "Close document" }).click();
    await page.getByRole("button", { name: "Toggle wrap" }).click();
    const { expand, close, settings } = await page.evaluate(() => fixture.results);
    assert.deepEqual([expand, close, settings], [1, 1, 1]);
    await page.setViewportSize({ width: 680, height: 840 });
    await page.locator(".home-stacked .home-divider").waitFor();
    assert.equal(await divider.getAttribute("aria-orientation"), "horizontal");
    await page.setViewportSize({ width: 1280, height: 840 });
  });

  await t.test("React editor, anchor capture and shared history commands", async () => {
    const values = await page.evaluate(() => {
      const { view, captureAnchor, undo, redo, results } = fixture;
      const editor = view(".workspace-content");
      const anchor = captureAnchor("Draft", { from: 0, to: 5 }, "rev");
      editor.dispatch({ changes: { from: 5, insert: "!" } });
      const changed = results.document;
      undo(editor);
      const undone = results.document;
      redo(editor);
      return [changed, undone, results.document, anchor.from, anchor.to];
    });
    assert.deepEqual(values, ["Draft!", "Draft", "Draft!", 0, 5]);
  });

  await t.test("the imperative editor asks the host before accepting a resolved edit", async () => {
    await assert.rejects(page.evaluate(() => {
      fixture.adapter.suggest({ from: 0, to: 5, quote: "Stale" }, "Second");
    }), /passage changed/);
    const id = await page.evaluate(() => {
      const { adapter, view } = fixture;
      view("#adapter").dispatch({ selection: { anchor: 0, head: 5 } });
      return adapter.suggest(adapter.selection(), "Second");
    });
    const accept = page.locator("#adapter .sg-edit-accept").first();
    await accept.click();
    const first = await page.evaluate(() => [fixture.verified[0], fixture.view("#adapter").state.doc.toString()]);
    assert.deepEqual(first, [[id, { from: 0, to: 5 }, "First line", "Second"], "First line"]);
    assert.deepEqual(await page.evaluate(() => fixture.finished), []);
    await page.evaluate(() => { fixture.results.allowed = true; });
    await accept.click();
    assert.equal(await page.evaluate(() => fixture.results.edit), "Second line");
    assert(await page.evaluate(() => fixture.adapter.history("undo")));
    assert.equal(await page.evaluate(() => fixture.results.edit), "First line");
    assert(await page.evaluate(() => fixture.adapter.history("redo")));
    assert.equal(await page.evaluate(() => fixture.results.edit), "Second line");
    assert.deepEqual(await page.evaluate(() => fixture.finished), [id]);
    const rejected = await page.evaluate(() => fixture.adapter.suggest({ from: 0, to: 6, quote: "Second" }, "Third"));
    await page.locator("#adapter .sg-edit-reject").first().click();
    assert.deepEqual(await page.evaluate(() => fixture.finished), [id, rejected]);
    assert.equal(await page.evaluate(() => fixture.results.edit), "Second line");
  });

  await t.test("review authorization sees the current range after the passage moves", async () => {
    const id = await page.evaluate(() => {
      fixture.results.allowed = false;
      return fixture.adapter.suggest({ from: 7, to: 11, quote: "line" }, "draft");
    });
    const accept = page.locator("#adapter .sg-edit-accept").first();
    await accept.waitFor();
    await page.evaluate(() => fixture.view("#adapter").dispatch({ changes: { from: 0, insert: "A " } }));
    await accept.click();
    const check = await page.evaluate(() => [fixture.verified.at(-1), fixture.results.edit, fixture.finished]);
    assert.deepEqual(check[0], [id, { from: 9, to: 13 }, "A Second line", "draft"]);
    assert.equal(check[1], "A Second line");
    assert(!check[2].includes(id));
    await page.locator("#adapter .sg-edit-reject").first().click();
    assert.equal(await page.evaluate(() => fixture.finished.at(-1)), id);
  });

  await t.test("nonce-only hosts keep diagram source without inline styles", async () => {
    await page.evaluate(() => fixture.diagram());
    await page.locator(".chat-log code").filter({ hasText: "flowchart LR" }).waitFor();
    assert.equal(await page.locator(".assistant-diagram-block").count(), 0);
  });

  await t.test("shared Home attributes messages and cancels only authorized work", async subtest => {
    const page = await openConsumer(subtest, dir, { view: true });
    const composer = page.locator("textarea.composer-textarea");
    await composer.waitFor();
    assert.equal(await page.locator(".message-participant, .active-work-cancel").count(), 0);
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.evaluate(() => fixture.room());
    const toggle = page.getByRole("button", { name: /Active work ·/ });
    await toggle.waitFor();
    assert.deepEqual(await page.locator(".message-participant").allTextContents(), ["Alex", "Riley", "Studio · Reply"]);
    assert.equal(await page.locator("[data-anchor-id=question] .message-content").textContent(), "Can we share the preview?");
    assert.equal(await page.locator(".assistant-document strong").textContent(), "preview");
    const self = page.locator("[data-anchor-id=question] .chat-message-user");
    const other = page.locator("[data-anchor-id=reply] .chat-message-user");
    const agent = page.locator("[data-anchor-id=answer].chat-message-assistant");
    await other.waitFor();
    const left = async element => (await element.boundingBox()).x;
    assert(await left(self) > await left(other) + 50);
    assert(Math.abs(await left(agent) - await left(other)) < 2);
    await composer.press("ArrowUp");
    assert.equal(await composer.inputValue(), "Can we share the preview?");
    await composer.press("ArrowDown");
    const capture = async index => {
      if (process.env.UI_DEMO) await page.locator(".home-slot").screenshot({ path: ".local/" + index + ".png", animations: "disabled" });
    };
    await composer.fill("Share with the team");
    await capture(1);
    await toggle.press("Enter");
    const list = page.locator(".active-work-list");
    await list.waitFor();
    assert.deepEqual(await list.locator("h3").allTextContents(), ["Needs you · 1", "Running · 2", "Queued · 1"]);
    assert.equal(await list.locator(".active-work-cancel").count(), 2);
    assert.equal(await list.getByRole("region", { name: "Running" }).getByText("Export report").count(), 0);
    assert.doesNotMatch(await list.ariaSnapshot(), /run_9c51bb82/);
    await list.getByRole("region", { name: "Queued" }).getByRole("button", { name: /^Export report/ }).focus();
    await page.keyboard.press("Tab");
    const cancel = page.getByRole("button", { name: "Cancel Export report · Cloud agent" });
    assert(await cancel.evaluate(el => el === document.activeElement));
    await capture(2);
    await page.keyboard.press("Space");
    await cancel.waitFor({ state: "detached" });
    assert.deepEqual(await page.evaluate(() => fixture.cancelled), [{ workspaceId: "room", threadId: "run_9c51bb82" }]);
    assert.equal(await page.evaluate(() => fixture.results.open), "");
    assert(await toggle.evaluate(el => el === document.activeElement));
    assert.match(await toggle.innerText(), /Active work · 3/);
    await capture(3);
    const stop = page.getByRole("button", { name: "Stop Build preview · Cloud agent" });
    await stop.press("Enter");
    await stop.waitFor({ state: "detached" });
    assert.deepEqual(await page.evaluate(() => fixture.cancelled[1]), { workspaceId: "room", threadId: "build" });
    await page.evaluate(() => fixture.grant());
    const granted = page.getByRole("button", { name: "Stop Check links · Cloud agent" });
    await granted.focus();
    await page.evaluate(() => fixture.revoke());
    await granted.waitFor({ state: "detached" });
    assert.equal(await list.locator(".active-work-cancel").count(), 0);
    await list.locator('[data-thread="audit"]').press("Escape");
    assert(await toggle.evaluate(el => el === document.activeElement));
    assert.equal(await composer.inputValue(), "Share with the team");
  });
  await t.test("two Home hosts keep labels, menus, focus and drafts scoped", async subtest => {
    const page = await openConsumer(subtest, dir);
    await page.locator("textarea.composer-textarea").waitFor();
    for (const explicit of [false, true]) {
      await page.evaluate(value => { window.focusHost = fixture.pair(value); }, explicit);
      const fields = page.locator(".paired textarea.composer-textarea");
      await fields.nth(1).waitFor();
      if (explicit) await page.locator("#team-composer-input").waitFor();
      const ids = await page.locator(".paired .composer-wrap [id]").evaluateAll(nodes => nodes.map(node => node.id));
      assert.equal(new Set(ids).size, ids.length);
      assert(ids.includes("chat-composer-input"));
      for (const index of [1, 0]) {
        const field = fields.nth(index);
        assert(await page.evaluate(i => window.focusHost[i](), index));
        assert(await field.evaluate(el => document.activeElement === el));
        if (!explicit) continue;
        await field.fill(index ? "Shared" : "Private");
        const label = page.locator(".paired label").filter({ hasText: index ? "Room message" : "Personal draft" });
        await page.evaluate(i => window.focusHost[1-i](), index);
        await label.click();
        assert(await field.evaluate(el => el.labels[0].control === el && document.activeElement === el));
        const prefix = index ? "team" : "chat";
        assert.equal(await page.getByTestId("composer-height-resizer").nth(index).getAttribute("aria-controls"), await field.getAttribute("id"));
        const trigger = page.locator("#" + prefix + "-attach-select");
        await trigger.click();
        const menu = page.getByRole("menu");
        await menu.waitFor();
        assert.equal(await menu.getAttribute("aria-labelledby"), await trigger.getAttribute("id"));
        await page.keyboard.press("Escape");
        await page.waitForFunction(id => document.activeElement.id === id, prefix + "-attach-select");
      }
      if (explicit) assert.deepEqual(await fields.evaluateAll(nodes => nodes.map(node => node.value)), ["Private", "Shared"]);
    }
  });
  await checkReview(t, () => openConsumer(t, dir));
  await checkHomeView(t, () => openConsumer(t, dir, { view: true }));

  await t.test("opted-in Mermaid resolves lazily and draws locally", async subtest => {
    const page = await openConsumer(subtest, dir, { diagrams: true });
    const diagram = page.locator(".assistant-diagram-block");
    await diagram.waitFor();
    await page.waitForFunction(() => document.querySelector(".assistant-diagram-block")?.dataset.diagramState !== "pending");
    assert.equal(await diagram.getAttribute("data-diagram-state"), "rendered", await diagram.innerText());
    const image = diagram.locator("img").first();
    await image.evaluate(node => node.decode());
    assert(await image.evaluate(node => node.naturalWidth > 0 && node.src.startsWith("data:image/svg+xml")));
  });
  assert.deepEqual(await page.evaluate(() => fixture.errors), []);
  await page.evaluate(() => fixture.dispose());
  assert.equal(await page.locator(".cm-editor, .nuanced-thread-ui").count(), 0);
  assert.equal(await page.evaluate(() => fixture.events.size), 0);
});

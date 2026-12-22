import assert from "node:assert/strict";

const active = locator => locator.evaluate(element => element === document.activeElement);
const settle = page => page.evaluate(async () => {
  for (let i = 0; i < 5; i++) await new Promise(requestAnimationFrame);
});

export async function checkHomeView(t, openConsumer) {
  const page = await openConsumer();
  const composer = page.getByPlaceholder("Write a message");
  const group = page.getByRole("group", { name: "Working", exact: true });
  const stop = page.getByTestId("cancel-chat");
  const settings = page.getByRole("button", { name: "Toggle wrap" });
  const editor = page.locator(".workspace-content .cm-content");
  const log = page.locator(".chat-log");
  const calls = () => page.evaluate(() => fixture.calls.flatMap(c => c.action ? [c.action.action] : []));
  const focus = () => page.evaluate(() => fixture.focus.at(-1)?.[0]);
  await composer.waitFor();

  for (const scenario of ["enter", "click", "stop", "settings", "editor", "failure"]) {
    await t.test("locked composer preserves keyboard ownership on " + scenario, async () => {
      const before = await calls();
      await composer.fill("Send a message");
      if (scenario === "click") await page.getByTestId("send-chat").click();
      else await composer.press("Enter");
      await stop.waitFor();
      assert(await active(group));
      assert.equal(await focus(), "group");
      const locked = group.getByPlaceholder("Working");
      assert(await locked.isDisabled());
      await page.keyboard.type("typing while locked");
      await page.keyboard.press("Enter");
      assert.equal(await locked.inputValue(), "");
      assert(await stop.isVisible());
      if (scenario === "settings") await settings.focus();
      if (scenario === "editor") await editor.focus();
      if (scenario === "stop") await stop.click();
      else await page.evaluate(failed => fixture.finish(failed), scenario === "failure");
      await composer.waitFor();
      if (scenario === "failure") await page.getByText("Request failed", { exact: true }).waitFor();
      const owner = scenario === "editor" ? editor : scenario === "settings" ? settings : composer;
      assert(await active(owner), scenario);
      assert.equal(await focus(), owner === composer ? "input" : "outside");
      assert.deepEqual((await calls()).slice(before.length), scenario === "stop" ? ["send", "cancel"] : ["send"]);
      assert(await page.evaluate(() => fixture.homeView.current.focusComposer()));
      await page.keyboard.type("Next");
      assert.equal(await composer.inputValue(), "Next");
    });
  }

  const gap = () => log.evaluate(el => el.scrollHeight - el.clientHeight - el.scrollTop);
  const position = () => page.evaluate(() => fixture.homeView.current.capturePosition().transcript);
  const offset = id => log.evaluate((el, id) => {
    const row = Array.from(el.querySelectorAll("[data-anchor-id]")).find(node => node.dataset.anchorId === id);
    return row.getBoundingClientRect().top - el.getBoundingClientRect().top;
  }, id);
  const resize = async (width, height) => {
    await page.setViewportSize({ width, height });
    await settle(page);
  };
  await t.test("tail follows split and stacked layouts until the reader scrolls away", async () => {
    await page.evaluate(() => fixture.messages(36));
    await page.waitForFunction(() => fixture.positions.at(-1)?.scrollHeight > 2000);
    for (const width of [1080, 680, 544, 1280]) {
      await resize(width, 840);
      assert(Math.abs(await gap()) <= 1, "end at width " + width);
      const last = await page.evaluate(() => fixture.positions.at(-1));
      assert.equal(last.atEnd, true);
      assert.deepEqual(last, await position());
    }
    await log.evaluate(el => { el.scrollTop = Math.round(el.scrollHeight / 3); });
    await settle(page);
    const start = await position();
    assert(!start.atEnd && start.anchor);
    const { anchorId, offset: before } = start.anchor;
    await resize(1000, 840);
    assert(Math.abs(await offset(anchorId) - before) <= 1);
    await resize(1280, 840);
    assert(Math.abs(await offset(anchorId) - before) <= 1);
    const jump = page.getByRole("button", { name: "Scroll to bottom" });
    await jump.press("Enter");
    await page.waitForFunction(() => fixture.positions.at(-1)?.atEnd);
    assert(Math.abs(await gap()) <= 1);
    await log.evaluate(el => { el.scrollTop -= 48; });
    await settle(page);
    assert(!(await position()).atEnd);
    await resize(1080, 840);
    assert(await gap() > 1);
  });

  await t.test("a bookmark restores the reading row and backward selection without overwriting a new draft", async () => {
    await composer.fill("Keep this draft.\n".repeat(15));
    await log.evaluate(el => { el.scrollTop = 600; });
    await settle(page);
    const saved = await composer.evaluate(field => {
      field.setSelectionRange(4, 12, "backward");
      field.scrollTop = 48;
      window.bookmark = fixture.homeView.current.capturePosition();
      return window.bookmark;
    });
    assert(!JSON.stringify(saved).includes("Keep this draft"));
    assert(saved.selection.scrollTop > 0);
    await editor.focus();
    await resize(1280, 840);
    await page.evaluate(() => fixture.homeView.current.scrollToBottom());
    await settle(page);
    assert(Math.abs(await gap()) <= 1);
    await composer.evaluate(field => field.setSelectionRange(0, 0));
    assert(await page.evaluate(() => fixture.homeView.current.restorePosition(window.bookmark)));
    await settle(page);
    assert(await active(composer));
    assert.deepEqual(await composer.evaluate(field => [field.selectionStart, field.selectionEnd, field.selectionDirection, field.scrollTop]),
      [4, 12, "backward", saved.selection.scrollTop]);
    const { anchorId, offset: before } = saved.transcript.anchor;
    assert(Math.abs(await offset(anchorId) - before) <= 1);
    const different = "Edit this draft.\n".repeat(15);
    await composer.fill(different);
    await composer.evaluate(field => field.setSelectionRange(2, 2));
    await editor.focus();
    assert(await page.evaluate(() => fixture.homeView.current.restorePosition(window.bookmark)));
    assert.equal(await composer.inputValue(), different);
    assert.equal(await composer.evaluate(field => field.selectionStart), 2);
  });

  await t.test("handles and bookmarks stay scoped to their conversation and release on unmount", async () => {
    await page.evaluate(() => { window.home = fixture.homeView.current; fixture.project(); });
    await page.getByText("Project response").waitFor();
    await settings.focus();
    const results = await page.evaluate(() => [
      window.home.focusComposer(), fixture.homeView.current.restorePosition(window.bookmark),
      fixture.positions.at(-1).conversationKey === fixture.homeView.current.conversationKey,
    ]);
    assert.deepEqual(results, [false, false, true]);
    assert(await active(settings));
    await page.evaluate(() => fixture.dispose());
    assert(await page.evaluate(() => fixture.homeView.current === null));
  });
}

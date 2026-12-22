import assert from "node:assert/strict";

const paragraph = "Copy this paragraph.";
const reason = "This draft has changed. Reject the suggestion and select the passage again.";
const active = locator => locator.evaluate(node => document.activeElement === node);
const describedBy = locator => locator.evaluate(node => document.getElementById(node.getAttribute("aria-describedby"))?.innerText);

export async function checkReview(t, openConsumer) {
  const page = await openConsumer();
  const host = page.locator("#root");
  const accept = host.getByRole("button", { name: "Accept edit" });
  const reject = host.getByRole("button", { name: "Reject edit" });
  const marker = host.getByRole("button", { name: "Comment: Review this change", exact: true });
  const dialog = host.getByRole("dialog", { name: "Review this change" });
  const open = async (count, index, file) => {
    await page.evaluate(args => {
      window.previousView = fixture.review.view.current;
      fixture.review.open(...args);
    }, [count, index, file]);
    await page.waitForFunction(() => {
      const { view, scroll } = fixture.review;
      return view.current && view.current !== window.previousView && scroll.current?.contains(view.current.dom);
    });
    await marker.waitFor();
    await accept.waitFor();
  };

  for (const [count, index] of [[3, 1], [11, 5]]) {
    await t.test(`only the selected paragraph (${index + 1} of ${count}) can be accepted after undo`, async () => {
      await open(count, index);
      const original = Array(count).fill(paragraph);
      const counts = await page.evaluate(() => [fixture.review.checks.length, fixture.review.decisions.length]);
      assert(await accept.isEnabled());
      await page.evaluate(insert => fixture.review.view.current.dispatch({ changes: { from: 0, insert } }), paragraph + "\n\n");
      await host.locator(".sg-edit-reason").waitFor();
      assert(await accept.isDisabled());
      assert.equal(await describedBy(accept), reason);
      assert.equal(await describedBy(reject), reason);
      assert(await reject.isEnabled());
      await accept.dispatchEvent("click");
      await marker.press("Enter");
      const disabled = dialog.getByRole("button", { name: "Accept", exact: true });
      assert(await disabled.isDisabled());
      assert.equal(await describedBy(disabled), reason);
      await disabled.dispatchEvent("click");
      const dismiss = dialog.getByRole("button", { name: "Reject" });
      await marker.press("Tab");
      await page.keyboard.press("Tab");
      assert(await active(dismiss), "Tab skips disabled Accept");
      await dismiss.press("Escape");
      await dialog.waitFor({ state: "hidden" });
      assert(await active(marker));
      const before = await page.evaluate(() => [fixture.review.edited(), fixture.review.checks.length, fixture.review.decisions.length]);
      assert.deepEqual(before, [[paragraph, ...original].join("\n\n"), ...counts]);
      assert(await page.evaluate(() => fixture.undo(fixture.review.view.current)));
      await host.locator(".sg-edit-reason").waitFor({ state: "detached" });
      assert(await accept.isEnabled());
      await accept.press("Enter");
      const after = await page.evaluate(() => [fixture.review.edited(), fixture.review.checks.at(-1), fixture.review.decisions.at(-1)]);
      const from = index * (paragraph.length + 2);
      const result = original.with(index, "Keep this one.").join("\n\n");
      assert.deepEqual(after, [result, ["thread", { from, to: from + paragraph.length }, original.join("\n\n"), "Keep this one."],
        ["thread", "suggestion", "accepted"]]);
    });
  }

  await t.test("late invalidation fails closed, rechecks eligibility and keeps keyboard rejection", async () => {
    await open(1, 0);
    await page.evaluate(() => { fixture.review.policy.allow = false; });
    await accept.press("Space");
    assert.equal(await page.evaluate(() => fixture.review.edited()), paragraph);
    const checks = await page.evaluate(() => fixture.review.checks.length);
    await page.evaluate(() => { Object.assign(fixture.review.policy, { stale: true, allow: true }); });
    await accept.press("Enter");
    await host.locator(".sg-edit-reason").waitFor();
    assert(await accept.isDisabled());
    assert.equal(await page.evaluate(() => fixture.review.checks.length), checks);
    await page.evaluate(() => { fixture.review.policy.stale = false; fixture.review.render(); });
    await host.locator(".sg-edit-reason").waitFor({ state: "detached" });
    assert(await accept.isEnabled());
    await page.evaluate(() => { fixture.review.policy.fail = true; fixture.review.render(); });
    await host.locator(".sg-edit-reason").waitFor();
    assert.match(await describedBy(accept), /can’t be verified/);
    await reject.press("Space");
    assert.deepEqual(await page.evaluate(() => [fixture.review.edited(), fixture.review.decisions.at(-1)]),
      [paragraph, ["thread", "suggestion", "rejected"]]);
    await page.evaluate(() => { fixture.review.policy.fail = false; });
  });

  await t.test("the wide margin also explains a blocked edit and supports rejection", async () => {
    await open(1, 0);
    await page.evaluate(() => {
      fixture.review.scroll.current.parentElement.style.width = "1280px";
      fixture.review.policy.stale = true;
      fixture.review.render();
    });
    const margin = host.locator(".sg-layer.is-margin");
    const button = margin.getByRole("button", { name: "Accept", exact: true });
    await button.waitFor();
    assert(await button.isDisabled());
    assert.equal(await describedBy(button), reason);
    const before = await page.evaluate(() => fixture.review.decisions.length);
    await margin.getByRole("button", { name: "Reject" }).press("Enter");
    assert.deepEqual(await page.evaluate(() => [fixture.review.edited(), fixture.review.decisions.length]), [paragraph, before + 1]);
    await page.evaluate(() => {
      fixture.review.scroll.current.parentElement.style.width = "";
      fixture.review.policy.stale = false;
    });
  });

  await t.test("deleting the entire passage leaves the explanation and Reject reachable", async () => {
    await open(1, 0);
    await page.evaluate(() => {
      const view = fixture.review.view.current;
      view.dispatch({ changes: { from: 0, to: view.state.doc.length } });
    });
    await host.getByRole("button", { name: /Detached comment/ }).press("Space");
    const disabled = dialog.getByRole("button", { name: "Accept", exact: true });
    assert(await disabled.isDisabled());
    assert.match(await describedBy(disabled), /passage changed/);
    const before = await page.evaluate(() => fixture.review.decisions.length);
    await dialog.getByRole("button", { name: "Reject" }).press("Enter");
    assert.deepEqual(await page.evaluate(() => [fixture.review.edited(), fixture.review.decisions.length]), ["", before + 1]);
  });

  await t.test("reply drafts survive Escape and a remount, stay file-scoped and clear on success", async () => {
    const reply = host.getByRole("combobox", { name: /Reply in thread/ });
    await open(1, 0);
    await marker.press("Enter");
    await reply.fill("  Keep this reply  ");
    for (const key of ["Enter", "Escape"]) {
      await reply.dispatchEvent("keydown", { key, code: key, isComposing: true, bubbles: true });
    }
    assert(await active(reply));
    assert.deepEqual(await page.evaluate(() => fixture.review.posts), []);
    await reply.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    assert(await active(marker));
    assert.deepEqual(await page.evaluate(() => fixture.review.changes.at(-1)), [
      { kind: "reply", fileId: "document", threadId: "thread", editId: "suggestion" }, "  Keep this reply  ",
    ]);
    await open(1, 0, "other");
    await marker.press("Enter");
    assert.equal(await reply.inputValue(), "");
    await open(1, 0);
    await marker.press("Enter");
    assert.equal(await reply.inputValue(), "  Keep this reply  ");
    await page.evaluate(() => { fixture.review.policy.post = false; });
    await reply.press("Enter");
    assert.deepEqual(await page.evaluate(() => fixture.review.saved()), ["  Keep this reply  "]);
    await page.evaluate(() => { fixture.review.policy.post = true; });
    await reply.press("Enter");
    await page.waitForFunction(() => !fixture.review.saved().length);
    assert.deepEqual(await page.evaluate(() => fixture.review.posts), ["Keep this reply", "Keep this reply"]);
    assert.equal(await reply.inputValue(), "");
  });

  await t.test("a late reply acknowledgement cannot erase the next draft", async () => {
    const reply = host.getByRole("combobox", { name: /Reply in thread/ });
    await open(1, 0);
    await marker.press("Enter");
    await reply.fill("First draft");
    await page.evaluate(() => { fixture.review.policy.defer = true; });
    await reply.press("Enter");
    assert(await reply.isDisabled());
    await open(1, 0);
    await marker.press("Enter");
    await reply.fill("Second draft");
    await page.evaluate(() => fixture.review.finish());
    assert.deepEqual(await page.evaluate(() => fixture.review.saved()), ["Second draft"]);
    await reply.press("Enter");
    await page.waitForFunction(() => !fixture.review.saved().length);
  });

  await t.test("comment drafts use the original selection and revision, with explicit discard", async () => {
    const comment = host.getByRole("combobox", { name: "Comment on this passage" });
    const select = async from => {
      await page.evaluate(from => {
        const view = fixture.review.view.current;
        view.focus();
        view.dispatch({ selection: { head: from, anchor: from + 4 } });
      }, from);
      await host.locator(".selection-comment").waitFor();
      await page.keyboard.press("ControlOrMeta+Alt+m");
      await comment.waitFor();
    };
    await open(3, 1);
    await select(0);
    await comment.fill("  A thought  ");
    await comment.press("Shift+Enter");
    await comment.press("Escape");
    await comment.waitFor({ state: "hidden" });
    const selection = { from: 0, to: 4, quote: "Copy" };
    assert.deepEqual(await page.evaluate(() => fixture.review.selections.at(-1)), selection);
    assert.deepEqual(await page.evaluate(() => fixture.review.changes.at(-1)), [
      { kind: "comment", fileId: "document", passage: selection, contentHash: "original" }, "  A thought  \n",
    ]);
    await open(3, 1);
    await select((paragraph.length + 2) * 2);
    assert.equal(await comment.inputValue(), "");
    await comment.press("Escape");
    await select(0);
    assert.equal(await comment.inputValue(), "  A thought  \n");
    const before = await page.evaluate(() => fixture.review.posts.length);
    await page.evaluate(() => fixture.review.view.current.dispatch({ changes: { from: 0, to: 4, insert: "Save" } }));
    await comment.press("Enter");
    assert.equal(await page.evaluate(() => fixture.review.posts.length), before);
    assert.equal(await comment.inputValue(), "  A thought  \n");
    await host.getByRole("button", { name: "Cancel comment" }).click();
    assert.deepEqual(await page.evaluate(() => fixture.review.saved()), []);
  });
}

# Nuanced UI

`@nuanced/ui` 0.1.1 contains the React components shared by Mew, Docs and Desktop.
It includes Home, priorities, the thread and composer, a CodeMirror Markdown
editor with inline suggestions, split panes, document controls and settings.
The host provides data, storage and privileged operations.

## Build and consume

Use the Node version in [.node-version](.node-version) with its bundled npm.
Choose a reviewed commit and keep that revision with your consumer lockfile.

```sh
git clone https://github.com/nuanced-dev/ui.git
cd ui
npm ci --ignore-scripts --no-audit --no-fund
npm run build
npm pack --ignore-scripts
```

The result is `nuanced-ui-0.1.1.tgz`. Copy the tarball to your React application
and install it there. The package is private to npm and is distributed through
this repository.

```sh
npm install ./nuanced-ui-0.1.1.tgz react@19.2.4 react-dom@19.2.4
```

Use an ESM browser bundler with CSS imports and dynamic imports. Keep one copy
of React, React DOM, `@codemirror/state` and `@codemirror/view`. The build
supplies JavaScript, declarations and compiled CSS. The consumer does not need
Tailwind or an application checkout.

```tsx
import { useState } from "react";
import { FileEditor, DocumentFooter } from "@nuanced/ui";
import "@nuanced/ui/style.css";

export function Draft() {
  const [text, setText] = useState("# Draft");
  return <>
    <FileEditor fileId="draft" content={text} onChange={setText} />
    <DocumentFooter content={text} saveState="dirty" />
  </>;
}
```

See the [typed consumer](test/consumer/index.tsx) for a running example with
a synthetic host. The [public entry point](src/index.ts) lists all exports.

## Home and threads

Pass a stable [HomeHost](src/docs/api.ts) to `HomeThreads`. A host can implement
the methods directly or adapt an existing request and change-event bridge.

```tsx
import { connectHost, HomeThreads, type HomeBridge } from "@nuanced/ui";

export function createHome(bridge: HomeBridge) {
  const host = connectHost(bridge);
  return {
    selectThread: host.selectThread,
    element: <HomeThreads host={host} toolbar={false} openThread={host.selectThread}
      composer={{ settings: ["model", "reasoning"], attachments: false,
        skills: false, allowFollowUp: false, allowQuestionDismiss: false,
        destination: "Current document" }} />,
  };
}
```

- Return a fresh [HomeThreadState](src/shared/homeThread.ts) for each read.
  Keep the workspace ID and thread ID together. `host.selectThread(target)`
  switches the mounted view. Each connection has its own selection. A new host
  object resets the view and its default drafts.
- The bridge returns `{ ok: true, value }` or `{ ok: false, error }`.
  Handle `home-thread` and `home-thread-act`. Emit `{ scope: "home" }` after
  changes and return an unsubscribe function from `onChange`. Supply
  `home-priorities` for revision-checked priority changes and
  `home-thread-skills` if skills are enabled.
- Use `actions`, `sidebarToggle` and `openThread` for host controls and
  navigation. `composer.renderArtifact` and `composer.renderVisualization`
  accept host renderers. Set `allowFollowUp: false` to keep Stop available
  during a run. Map remote execution to `capabilities.remote` and
  `execution: "remote"`. Set `hostManaged` on independently available models
  and include `"pdf"` in `inputModalities` for PDF-capable models.
- Pending questions keep Stop available and provide a button to focus the
  current question. When follow-ups are enabled, Enter in the composer goes
  to the question and keeps the draft. Set `allowQuestionDismiss: false` when
  the host requires an answer or an explicit Stop. Otherwise Escape in the
  question can submit an empty answer map. Answers marked `isSecret` remain
  masked in the UI. The host still receives the actual answer.
- Drafts, selection, dismissed previews and composer height are in memory by
  default. For opt-in persistence, pass `drafts={createDraftStore(storage, key)}`
  and a scoped `composer.preferences` store. The draft store persists only text.
- For direct thread integration, use `ThreadUiRoot`, `localThreadApi`,
  `localThreadSnapshot` and `LocalThreadPane`. `ChatComposer`, `ApprovalPanel`,
  `ActiveWork` and `BackToHome` expose lower-level controls. `Priorities` places
  its panel beside the composer in the same root.

Validate operations, targets, permissions and revision numbers at the host
boundary. Reject unsupported requests. Treat message content, links, file
references and suggested filenames as untrusted input. Only the host can grant
file access, choose a save location, open external links or execute actions.
Use the optional `previews` adapter only for authorized files. An HTML preview
uses a sandboxed frame with scripts disabled.

## Editor and layout

- Give `FileEditor` a stable, unique `fileId` and echo `onChange(text, anchors)`
  into `content`. The host owns original bytes, comparison, recovery and saving.
  Pass `createEditorHistory()` to `history` for a bounded per-host history across
  file switches. `Editor`, `EditorView`, `captureAnchor`, `undo`, `redo` and
  `runEditCommand` share the editor runtime.
- Provide `suggestions` for annotation callbacks. Its optional synchronous
  `verifyEdit(threadId, range, content, replacement)` receives the final resolved
  UTF-16 range in LF-normalized text immediately before an edit. When supplied,
  it must return `true` to proceed. Check identity, current text and range against
  the approved passage. Document mentions, people and media have explicit
  providers or support callbacks.
- For imperative hosts, `mountFileEditor(element, { fileId, content, change, error, verifyEdit, finishReview })`
  returns `selection()`, `suggest(passage, replacement)`, `history("undo" | "redo")`
  and `destroy()`. The suggestion ID returned by `suggest` identifies the edit
  thread for the guard. Supply `finishReview(threadId)` to clear host review
  state after acceptance, rejection or completion. A failed check leaves the
  review open. The adapter generates an ID if `fileId` is omitted. Dispose on close.
- Give `.workspace.home-split` a definite height and place `.home-slot`,
  `HomeDivider` and `.workspace-content` inside it. Put `BesideToolbar` first in the
  content pane. `HomeDivider` supports arrow keys, Home, End and a double-click
  reset. Set `stackBelow` to a width or a function of the available height.
- Use `SettingsPage`, `SettingsSection`, `SettingsRow` and `SettingsLabel` with
  host-provided controls. `CommandButton`, `Icon` and `SaveIndicator` are also
  exported.

## Styles, assets and content policy

`@nuanced/ui/style.css` is the full renderer stylesheet. It sets document
defaults and uses CSS `@scope` to separate document and thread styles. Use
a modern Chromium renderer and set `data-theme="light"` or `"dark"` on
`document.documentElement`. For a thread-only host, import
`@nuanced/ui/thread.css` and set `theme` on `ThreadUiRoot`. Import
`@nuanced/ui/dimensions.css` for control dimensions alone. The full stylesheet
already includes both. Apply host geometry and window insets last.

The UI embeds its marks as data URLs. The same files are available under
`@nuanced/ui/assets/favicon-48.png` and `@nuanced/ui/assets/mark-gradient-flat.svg`.
Allow data images for the marks and blob images for local media when needed.
With a nonce-based style policy, call `setStyleNonce(nonce)` once before mounting
to configure menu, preview and editor styles. An editor can also take
`styleNonce` directly. Keep scripts and styles local and serve all bundler chunks.

Mermaid fences display source by default. For hosts that already support
Mermaid's inline SVG styles, opt in with `composer.diagrams` or the editor's
`diagrams` prop. Rendering loads Mermaid locally on demand. Keep source display
in nonce-only renderers.

## Verification and licenses

`npm run verify` builds and tests the package. Set `CHROME_PATH` to a local
Chrome or Chromium executable, or use a matching Playwright Chromium cache.
The tests pack the tarball, restore only locked consumer packages offline,
type-check and bundle outside the checkout, and exercise both editor interfaces
and the thread UI in fresh headless contexts. CI also compares every output
hash and the packed tarball integrity across two builds.

Nuanced-owned code is [MIT licensed](LICENSE). See
[third-party notices](THIRD_PARTY_NOTICES.md) for other terms and a
layout-base attribution question to review before shipping bundled diagram
dependencies. The build includes `dist/licenses.json` and
`dist/THIRD_PARTY_NOTICES.txt`. Retain relevant notices and verify any dependency
versions your host resolves differently.

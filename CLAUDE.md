# Add Attachment — working notes for AI agents

Obsidian plugin: attach several files to a note at once, with a link inserted for each,
optionally renamed after the note and downscaled if they are images.

The design notes live outside this repo, so treat the code as the source of truth.

## Modules (`src/`)

| File | Role |
|---|---|
| `main.ts` | Plugin class: 2 commands + 2 ribbon icons, `run(mode)` pipeline, settings load/migrate |
| `attachmentPicker.ts` | Hidden `<input type=file multiple>`, resolves to `File[]` (or `[]` on cancel) |
| `attachmentProcessor.ts` | Canvas resize; returns `null` to mean "copy the original untouched" |
| `naming.ts` | `AttachmentNamer` — collision-free `<note>_<index>.<ext>` paths |
| `linkInserter.ts` | `buildLink` + `insertLinks` (one edit per batch) |
| `settings.ts` | Settings interface, defaults, declarative settings tab |

`mode` is `"normal" | "original"` and is **stated by each call site**, never inferred from
the shape of a settings override. `"original"` applies `RAW_OVERRIDES` (no rename, no
resize) regardless of saved settings.

## Hard constraint: desktop and mobile

One JS bundle runs in both Electron (desktop) and a Capacitor WebView (mobile, Android in
particular). Therefore:

- **No Node.js APIs** (`fs`, `path`, `os`, `child_process`) and no native dependencies in
  the plugin bundle. Image work goes through the **Canvas API**, never an image library.
- Write to the vault with `app.vault.createBinary()`; get the target path from
  `app.fileManager.getAvailablePathForAttachment()`. Never parse the user's
  "Default location for new attachments" setting by hand.
- `manifest.json` must keep `isDesktopOnly: false`.
- Process a batch **sequentially**. Resizing decodes an image at full resolution, so
  parallel work would spike memory and block the UI thread on a phone.
- `minAppVersion` does **not** bound the WebView version on Android: there the system
  WebView is a separate, independently updated APK. Never reason "our floor is modern, so
  this browser feature exists".

## Obsidian API compatibility

- `minAppVersion` is **1.13.1**. The floor is set by the declarative settings API
  (`getSettingDefinitions()` and its control types are `@since 1.13.0`), so it cannot go
  lower without reverting the settings tab to the deprecated `display()`.
- The `obsidian` dev dependency is pinned **ahead** of that floor (1.14.4). Anything newer
  than `minAppVersion` must therefore be **guarded at runtime**, not just typed. See
  `isOutsideVault()` in `main.ts`: `typeof TExternalFile === "function"` before
  `instanceof`, because the class is absent on older versions and `instanceof undefined`
  throws.
- When touching an API, check `@since` / `@deprecated` in
  `node_modules/obsidian/obsidian.d.ts`. Keep the codebase free of deprecated APIs —
  notably **no `display()`** and **no `setDynamicTooltip()`** (both deprecated in 1.13).
- Conditional settings rows use `visible: () => …` plus `refreshDomState()` from
  `setControlValue`; persistence is overridden to go through `plugin.saveSettings()`.

## Rules that are easy to get wrong

**Attachment naming.** The next index is `MAX(existing index) + 1`, *not* `count + 1`, and
every path is re-checked against the vault before it is used. Deleting an attachment from
the middle leaves a gap (`_1`, `_3`), and a count-based index would hand out `_3` again and
overwrite a file. The source of truth is the files on disk, not the links in the note.

**Picker cancel detection.** `<input type=file>` reports nothing when the dialog is
cancelled. Both signals are armed at once — the `cancel` event and a focus heuristic — and
`finish()` is idempotent so the first one to arrive wins.

> Never gate this on `"oncancel" in HTMLInputElement.prototype`. It looks like a feature
> test but is always truthy: `oncancel` is a *global* handler on `HTMLElement.prototype`
> dating to the `<dialog>` era. 0.5.1 shipped that mistake, which made the fallback
> unreachable and left `pickFiles()` unresolved forever on WebViews without the event.

**Settings migrations.** Renaming a persisted settings key requires a migration in
`loadSettings()`, or every user's stored value silently resets. `jpegQuality` →
`imageQuality` is the worked example; keep migrations idempotent.

**Resize failures are not errors.** `tryResize()` never throws; returning `null` means the
file is copied at its original size. That is the safe fallback for an undecodable format
(HEIC on older WebViews) or a failed decode of a very large photo.

## Community plugins directory review

The directory runs an automated review. These are the rules it has actually enforced here:

- A command's `id` must not contain the plugin id, and its `name` must not contain the
  plugin name — Obsidian already shows the plugin name beside the command. Renaming a
  command id **breaks users' hotkeys and mobile toolbar buttons**, so get it right before
  listing rather than after.
- Build DOM with Obsidian's `createEl` / `el.createEl`, not `document.createElement`.
- No inline styles — put them in `styles.css` and add a class.
- No unnecessary type assertions.
- Don't depend on the `builtin-modules` package; use `builtinModules` from `node:module`.
- Release assets carry **artifact attestations** (`actions/attest-build-provenance`, which
  needs `id-token: write` and `attestations: write`).

## Build, deploy, release

```bash
npm install
npm run dev           # watch build
npm run build         # type-check + production bundle
npm run deploy        # copy manifest.json + main.js + styles.css into a vault
npm run build:deploy  # both
```

`npm run deploy` takes the target vault from the `OBSIDIAN_VAULT` environment variable,
falling back to a path hardcoded in `deploy.mjs` — set the variable rather than relying on
that. There is no live reload on mobile: build on desktop, let the plugin folder sync to
the device, then reload the app.

`npm run build` type-checks with `-skipLibCheck`. That is deliberate: the pinned
`obsidian.d.ts` has internal inconsistencies with current TypeScript, and they are not our
code. Check `npx tsc --noEmit -p tsconfig.json 2>&1 | grep "src/"` if you want to be sure
only `src/` is clean.

**Releasing:**

1. Bump the version in `manifest.json`, `package.json` **and** `versions.json`
   (`"X.Y.Z": "<minAppVersion>"`).
2. Push the branch, merge the PR.
3. Tag the merged commit — Obsidian tags have **no `v` prefix** and must equal the manifest
   version — and push the tag. `release.yml` then builds, attests and publishes the release
   with `manifest.json`, `main.js` and `styles.css`.

The directory reads `manifest.json` at **HEAD of the default branch**, so it must agree
with the latest release. A mismatch there is the classic cause of a rejected submission.

## Working in this repo

- Code changes go on a branch and land through a pull request; never commit to `main`
  directly. Tags and releases are cut from `main` after the merge.
- `main.js` and `node_modules/` are gitignored; `package-lock.json` is committed.
- Push over SSH.

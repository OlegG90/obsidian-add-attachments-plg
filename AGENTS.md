# Working on Add Attachment

Instructions for coding agents (and people) changing this repository. `CLAUDE.md` adds what is specific
to Claude Code.

## The project

Add Attachment (`add-attachment`) is an Obsidian community plugin: attach several files to a note at once, with
a link inserted for each, optionally renamed after the note and downscaled if they are images. It is listed in
the community directory.

**`docs/spec.md` is the specification:** what the plugin does, and the decisions behind it. Read it before
designing a feature, and update it in the same pull request when the behaviour changes. Where it differs from
the code, find out which of the two is wrong. The purpose, the comparison with a similar plugin and the history
are in the maintainer's Obsidian vault, in Ukrainian.

### Modules (`src/`)

| File | Role |
|---|---|
| `main.ts` | Plugin class: 2 commands + 2 ribbon icons, `run(mode)` pipeline, settings load/migrate |
| `attachmentPicker.ts` | Hidden `<input type=file multiple>`, resolves to `File[]` (or `[]` on cancel) |
| `attachmentProcessor.ts` | Canvas resize; returns `null` to mean "copy the original untouched" |
| `naming.ts` | `AttachmentNamer` — collision-free `<note>_<index>.<ext>` paths |
| `linkInserter.ts` | `buildLink` + `insertLinks` (one edit per batch, always into the note the files were added for) |
| `settings.ts` | Settings interface, defaults, declarative settings tab |

`mode` is `"normal" | "original"` and is **stated by each call site**, never inferred from
the shape of a settings override. `"original"` applies `RAW_OVERRIDES` (no rename, no
resize) regardless of saved settings.

### Other files

| Path | What |
|---|---|
| `styles.css`, `manifest.json` | Styles and the plugin's metadata, published with `main.js` |
| `versions.json` | Which Obsidian version each release needs |
| `docs/spec.md` | What the plugin does and why |
| `test` | Tests of the names, the links and the settings migration, on a made-up vault in memory (`vault.ts`) |
| `esbuild.config.mjs`, `test.mjs`, `deploy.mjs`, `clean.mjs` | Build, test runner, copy into a vault, removal of the build |
| `.github/workflows` | `build.yml` (every pull request), `audit.yml` (known vulnerabilities), `release.yml` (releases) |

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

- `minAppVersion` is **1.13.1**. The floor is set by the declarative settings API:
  `getSettingDefinitions()` is `@since 1.13.0`, and the `displayFormat` of its slider 1.13.1. It
  cannot go lower without reverting the settings tab to the deprecated `display()`.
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
(a damaged image, for example) or a failed decode of a very large photo.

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

## Other rules

- **English** for code, comments, commit messages and PRs.
- **Write like the surrounding code.** The project uses no formatter; don't run one, and keep each file's
  line endings.
- `main.js` and `node_modules/` are gitignored; `package-lock.json` is committed.
- Push over SSH.
- Never commit secrets or files of a real vault. Checks use made-up files.
- Delete or overwrite files, branches, tags or data only after the maintainer confirms. A task's own branch
  goes after its merge without asking.

## Workflow

Every change goes through a branch and a pull request; nothing is committed to `main` directly.

0. **Record first, then do.** The task has a ticket on the board before the first edit: `todo`, with a
   description and acceptance criteria. Set it to `progress` before starting. No ticket, no work; a small
   fix needs one line. Work found on the way gets a ticket of its own. A GitHub issue from a user gets a
   ticket that links to it.
1. **Requirements.** Work out what is asked for, what it changes for the user, and what is unclear. Compare
   it with the spec and with what the plugin already does. Ask before writing code.
2. **Sync:** `git fetch`, switch to `main`, `git pull --ff-only`. If the checkout has uncommitted changes,
   stop and ask; never stash or discard them silently.
3. **Branch** from the updated `main`: `feat/…`, `fix/…`, `docs/…`, `ci/…`, `chore/…`.
4. **Implement** on that branch, with tests where names, links or stored settings change, and update
   `docs/spec.md` when the behaviour changes and the README when users see it.
5. **Review** the branch diff for bugs, against the spec and the directory rules, and fix what the review
   confirms.
6. **Simplify:** a quality pass over the diff, with no change in behaviour.
7. **Pull request** against `main`, never against another branch. Say what changed and why, and how it was
   verified: the build and the tests, plus what was checked in Obsidian on the desktop and on the phone, and what wasn't.
   Note any breaking change, such as a renamed command id or setting; `Closes #n` when there is an issue.
   The checks must be green; a red one is fixed, not bypassed.
8. **Merging is the maintainer's call.** Before anything that depends on a merge (a tag, deleting a
   branch), check that `gh pr view <n> --json state` says `MERGED` and that the branch's last commit is in
   `main` (after a squash or rebase merge: that its changes are). After the merge, sync `main`, delete the branch and set the ticket to `done`.

Pull requests of Dependabot need no ticket. The maintainer merges them once the checks are green; one that
needs changes in the code gets a ticket first. The checks don't run `release.yml`: an update of an action used
only there shows its effect at the next release.

A milestone closes when the maintainer has walked its scenario in Obsidian, not when the checks pass.

## Board

The tickets are in the maintainer's vault, in Ukrainian: `40 Проєкти/Obsidian-Projects/AddAttachment/Board`. The
rules of that folder are in the `AGENTS.md` beside it. Without access to the vault, say in the pull request
which ticket it needs.

## Building and checking

```bash
npm install
npm run dev           # watch build
npm run build         # type-check (src and test) + production bundle
npm test              # the tests, with Node's own runner
npm run deploy        # copy manifest.json + main.js + styles.css into a vault
npm run build:deploy  # both
npm run clean         # remove main.js, the only build output
```

- `deploy.mjs` copies into `.obsidian/plugins/add-attachment/` of the vault in `OBSIDIAN_VAULT`, by default the
  maintainer's own. It replaces the plugin that the maintainer uses, so ask before running it, and set the variable
  rather than rely on the fallback.
- `npm run build` type-checks with `-skipLibCheck`. That is deliberate: the pinned `obsidian.d.ts` has internal
  inconsistencies with current TypeScript, and they are not our code. Check
  `npx tsc --noEmit -p tsconfig.json 2>&1 | grep "src/"` to be sure that `src/` is clean.
- **CI** runs on every pull request: types, the production build and the tests, `clean` with a new build after
  it, and an audit of the dependencies.
- **The tests cover what could damage a vault or lose a setting:** the names of new attachments, the links and
  the migration in `loadSettings()`. A change there comes with a test. The picker, the resizing and `run()`
  are not covered: check them in Obsidian. The vault of the tests tells names apart by case, as Obsidian's own
  lookup does, but the disk of Windows does not.
- **Check a change in Obsidian** before the pull request: desktop, and the phone when it touches the picker, the
  images or the paths. There is no live reload on mobile: build on the desktop, copy the plugin's folder to the
  device, then reload the app.
- **Dependencies:** everything is a dev dependency, and none ends up in `main.js`.
  `obsidian` is pinned ahead of `minAppVersion` on purpose, so Dependabot leaves it alone; raise it by hand and
  check what is newer than the floor.

## Versions and releases

1. On a branch, bump `manifest.json`, `package.json` (with `package-lock.json`) **and** `versions.json`
   (`"X.Y.Z": "<minAppVersion>"`); open a PR and wait for the maintainer to merge it.
2. Tag the merged commit with the exact version, **no `v` prefix**, and push the tag.
3. `release.yml` builds, attests and publishes `manifest.json`, `main.js` and `styles.css`.

The directory reads `manifest.json` at **HEAD of the default branch**, so it must agree with the latest release.
A mismatch there is the classic cause of a rejected submission.

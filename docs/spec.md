# Add Attachment: specification

What the plugin does and why. A change in behaviour changes this file in the same pull request. How to
install and use the plugin is in the [README](../README.md); the rules for working on the code, among them
those of the community directory, are in [AGENTS.md](../AGENTS.md).

## Purpose

Attach several files to the current note at once, on the desktop and on the phone, and insert a link to each.
On the way in a file can be renamed after the note, and a large image scaled down, which people otherwise do
afterwards with scripts.

### Principles

1. **Never overwrite a file.** A new attachment gets a free name; if the name turns out to be taken after all,
   Obsidian refuses the file and it counts as failed.
2. **An attachment comes before its processing.** An image that can't be scaled is saved as it is.
3. **Obsidian's settings are not repeated.** Where attachments go and what a link looks like is set in Obsidian.
4. **Public API only,** and one bundle for the desktop and mobile, without Node APIs.

## Commands

| Id | Name | Icon | Rename and resize |
|---|---|---|---|
| `attach-files` | Attach files to current note | `paperclip` | by the settings |
| `attach-original-files` | Attach original files (keep names, no resize) | `files` | always off |

Both have a ribbon button too, and go through the same steps. None has a default hotkey. The ids are public:
users bind hotkeys and buttons of the mobile toolbar to them, so they don't change.

## Attaching

1. **The note.** A note must be open in editing mode (source or Live Preview) and be in the vault. Otherwise no
   dialog opens. Obsidian offers the commands only where there is an editor; the ribbon buttons are always there,
   and a notice says what is wrong.
2. **The dialog.** The system's own file dialog, for any number of files of any type.
3. **The note again.** The dialog can stay open for long, so the active note is looked up once more. The files
   go to the note that is active now; if there is none that can take them, nothing is saved.
4. **The files, one after another:** scale the image, choose the name, save. A missing folder is
   created. A file
   that fails is logged to the console and doesn't stop the others.
5. **The links,** all in one edit when the last file is done, into the note of step 3 ([below](#links)).

A notice counts the files while they are processed. At the end another one says how many were added and, if
any, how many failed.

### Cancelling the dialog

Nothing changes, and no notice is shown. Older WebViews don't report that a dialog was cancelled; there the
plugin concludes it 10 seconds after the window gets the focus back. The delay is long on purpose: on them the
chosen files can arrive after the focus, and losing them is worse than a slow cancel.

## Names

With **Rename attached files** off, and always for *Attach original files*, a file keeps its name. If it is
taken, Obsidian adds a number of its own.

With it on, the name is `<note>_<index>.<ext>`:

- **The note's name** goes in without the characters `< > : " / \ | ? *`, without spaces at its ends, and
  with `_` for each run of spaces inside. If nothing is left of it, `attachment` is used.
- **The index** is the highest one in the target folder plus one, whatever the extension: after `Note_1.jpg` and
  `Note_3.pdf` comes `Note_4`. A gap is not filled.
- **What counts as an index:** a file `<note>_<number>`, with one extension or none, in any case, with a
  number of at most 15 digits. A longer one is taken for something else, such as a timestamp. Folders don't
  count.
- **Every name is checked** against the vault before it is used, and the index grows until the name is free.
- **The extension** is that of the file, in lowercase.

The files in the folder decide, not the links in the note: a link can be deleted while its file stays.

## Images

With **Resize images** on, a `jpg`, `jpeg`, `png` or `webp` whose longest side is above the threshold is scaled
down to it in proportion and saved in its own format. The quality setting applies to JPEG and WebP; PNG has
none.

- The rotation recorded in a photo is applied to its pixels. The rest of its metadata, such as the place and
  the time, is not kept in a scaled image.
- An image within the threshold, any other format, and an image that can't be decoded or encoded are saved
  byte for byte. No notice says that an image could not be scaled; most such failures are logged to the console.

## Links

- The style of a link, wikilink or Markdown, and its path are Obsidian's own.
- Images, audio, video and PDF that Obsidian can show are embedded, with a `!` before the link. Other files get
  a plain link.
- The links go in at the cursor and replace the selection, if there is one. A batch is one edit, so one undo
  removes all its links; the files stay.
- **They always go into the note the files were added for.** If its tab shows something else by the time the last
  file is done, is in reading mode or is closed, the links go to the end of the note, on a line of their own, and
  the notice says so; if the note is not open in an editor then, undo doesn't remove them. If the note can't be written any more, for example because it was deleted, a notice says that
  the files are saved without links.
- The separator stands only between the links of a batch, not after the last one.

## Settings

| Setting | Key | Default |
|---|---|---|
| Rename attached files | `renameFiles` | on |
| Resize images | `imageResizeEnabled` | on |
| Resize threshold (px) | `resizeThreshold` | 1600, from 64 to 20000 |
| Image quality | `imageQuality` | 0.85, from 0.1 to 1 |
| Separator between links | `linkDelimiter` | new line; or a blank line, a space, nothing |

- The threshold and the quality are shown only while **Resize images** is on.
- A value that is missing gets its default. `jpegQuality` of versions before 0.5.0 becomes `imageQuality` once,
  when the settings are loaded.

## Limitations

- **Animated images:** GIF is never scaled. An animated WebP or PNG above the threshold becomes a still image.
- **HEIC** is not scaled and gets a plain link, because Obsidian doesn't show it.
- **Very large photos** are decoded in full before they are scaled. On a phone with little memory that can fail;
  the photo is then saved as it is.
- **A platform that can't encode WebP** gives PNG data instead, and the plugin doesn't notice: the file keeps
  the name `.webp`.

## Decisions

- **`MAX + 1`, not a count.** With `_1` and `_3` left after a deletion, a count would give `_3` again. Filling the
  gap would put a new file among the old ones.
- **One file at a time.** Scaling several large photos at once would need too much memory on a phone and block
  its interface.
- **A dropdown for the separator.** On a phone there is no sane way to type a line break into a text field.
- **Both signs of a cancelled dialog are waited for at once.** Whether a WebView reports it can't be asked in
  advance; [AGENTS.md](../AGENTS.md) says why.
- **`minAppVersion` is 1.13.1,** for the declarative settings tab.

import { App, MarkdownView, TFile } from "obsidian";

/** Extensions Obsidian renders as embeds — get a leading "!" so they show inline. */
const EMBEDDABLE = new Set([
	// images
	"png", "jpg", "jpeg", "gif", "bmp", "svg", "webp", "avif",
	// audio
	"mp3", "wav", "m4a", "ogg", "3gp", "flac",
	// video
	"mp4", "webm", "ogv", "mov", "mkv",
	// documents
	"pdf",
]);

/**
 * Builds a link to the attachment, honouring the user's link style (wikilink vs.
 * markdown) via generateMarkdownLink. Embeddable files get a leading "!".
 */
export function buildLink(app: App, file: TFile, sourcePath: string): string {
	const link = app.fileManager.generateMarkdownLink(file, sourcePath);
	const prefix = EMBEDDABLE.has(file.extension.toLowerCase()) ? "!" : "";
	return `${prefix}${link}`;
}

/**
 * Inserts all links into `note`: at the cursor of `view` while it still shows the note in
 * editing mode, otherwise at the end of the note. Returns where they went.
 *
 * The view may have moved on while the files were processed: another note opened in its
 * tab, reading mode, or the tab closed. Its editor object lives on in the first two cases,
 * so writing through it unasked would put the links into whatever it holds now.
 *
 * One edit in either case: a single undo step at the cursor, and the delimiter lands only
 * BETWEEN links (no stray trailing whitespace/newline).
 */
export async function insertLinks(
	app: App,
	view: MarkdownView,
	note: TFile,
	links: string[],
	delimiter: string,
): Promise<"cursor" | "end"> {
	const text = links.join(delimiter);
	const views = app.workspace.getLeavesOfType("markdown").map((leaf) => leaf.view);
	const editable = views.filter(
		(v): v is MarkdownView => v instanceof MarkdownView && v.file === note && v.getMode() === "source",
	);

	if (editable.includes(view)) {
		if (text) view.editor.replaceSelection(text);
		return "cursor";
	}
	if (!text) return "end";

	// Open in another tab: through its editor, which may hold text not yet on disk.
	if (editable.length > 0) {
		const editor = editable[0].editor;
		const end = editor.offsetToPos(editor.getValue().length);
		editor.replaceRange(onNewLine(editor.getValue(), text), end);
	} else {
		await app.vault.process(note, (data) => data + onNewLine(data, text));
	}
	return "end";
}

/** `text` as it is added after `before`, on a line of its own. */
function onNewLine(before: string, text: string): string {
	return before && !before.endsWith("\n") ? `\n${text}` : text;
}

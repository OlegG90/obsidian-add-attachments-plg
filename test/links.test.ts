import { strict as assert } from "node:assert";
import { test } from "node:test";
import { App, Editor, EditorPosition, MarkdownView, TFile, WorkspaceLeaf } from "obsidian";
import { buildLink, insertLinks } from "../src/linkInserter";
import { fakeApp } from "./vault";

function link(path: string): string {
	const app = fakeApp([path]);
	return buildLink(app, app.vault.getAbstractFileByPath(path) as TFile, "dir/Note.md");
}

/** A tab with `file` open, its text in an editor whose cursor is after the first character. */
function tab(file: TFile, text: string, mode: "source" | "preview" = "source") {
	const view = new MarkdownView({} as WorkspaceLeaf);
	const state = { text, edits: 0 };
	const write = (next: string) => {
		state.text = next;
		state.edits++;
	};
	view.file = file;
	view.getMode = () => mode;
	view.editor = {
		getValue: () => state.text,
		offsetToPos: (offset: number) => ({ line: 0, ch: offset }),
		replaceSelection: (added: string) => write(state.text.slice(0, 1) + added + state.text.slice(1)),
		replaceRange: (added: string, from: EditorPosition) => write(state.text.slice(0, from.ch) + added + state.text.slice(from.ch)),
	} as unknown as Editor;
	return { view, state };
}

/** Inserts into the note through `view`, with `open` tabs and the note's text on disk. */
async function insert(note: TFile, view: MarkdownView, open: MarkdownView[], links = ["[[1]]", "[[2]]"], disk = "disk") {
	const state = { disk, writes: 0 };
	const app = {
		workspace: { getLeavesOfType: () => open.map((shown) => ({ view: shown })) },
		vault: {
			process: async (file: TFile, change: (data: string) => string) => {
				assert.equal(file, note);
				state.disk = change(state.disk);
				state.writes++;
			},
		},
	} as unknown as App;
	return { where: await insertLinks(app, view, note, links, "\n"), ...state };
}

test("what Obsidian can show is embedded, whatever the case of its extension", () => {
	for (const path of ["a/Note_1.jpg", "IMG.JPG", "voice.m4a", "clip.mp4", "doc.pdf"]) {
		assert.equal(link(path), `![[${path}]] in dir/Note.md`);
	}
});

test("other files get a plain link", () => {
	assert.equal(link("data.zip"), "[[data.zip]] in dir/Note.md");
	assert.equal(link("LICENSE"), "[[LICENSE]] in dir/Note.md");
});

test("the links go in at the cursor, in one edit, with the separator only between them", async () => {
	const note = new TFile();
	const { view, state } = tab(note, "ab");
	assert.deepEqual(await insert(note, view, [view]), { where: "cursor", disk: "disk", writes: 0 });
	assert.deepEqual(state, { text: "a[[1]]\n[[2]]b", edits: 1 });
});

test("without links nothing is written, wherever the note is", async () => {
	const note = new TFile();
	const { view, state } = tab(note, "ab");
	assert.equal((await insert(note, view, [view], [])).writes, 0);
	assert.equal((await insert(note, view, [], [])).writes, 0);
	assert.equal((await insert(note, tab(new TFile(), "other").view, [view], [])).writes, 0);
	assert.equal(state.edits, 0);
});

test("another note opened in the tab stays as it is; the links go to the end of the right one", async () => {
	const note = new TFile();
	const { view, state } = tab(new TFile(), "other");
	assert.deepEqual(await insert(note, view, [view]), { where: "end", disk: "disk\n[[1]]\n[[2]]", writes: 1 });
	assert.equal(state.edits, 0);
});

test("a closed tab and reading mode: the links go to the end of the file", async () => {
	const note = new TFile();
	const closed = tab(note, "ab");
	assert.equal((await insert(note, closed.view, [])).disk, "disk\n[[1]]\n[[2]]");
	const reading = tab(note, "ab", "preview");
	assert.equal((await insert(note, reading.view, [reading.view])).disk, "disk\n[[1]]\n[[2]]");
	assert.equal(closed.state.edits + reading.state.edits, 0);
});

test("a note open in another tab gets the links through that tab's editor, at the end", async () => {
	const note = new TFile();
	const first = tab(new TFile(), "other");
	const second = tab(note, "ab");
	assert.deepEqual(await insert(note, first.view, [first.view, second.view]), { where: "end", disk: "disk", writes: 0 });
	assert.deepEqual(second.state, { text: "ab\n[[1]]\n[[2]]", edits: 1 });
	assert.equal(first.state.edits, 0);
});

test("no empty line is added at the end of a note", async () => {
	const note = new TFile();
	const { view } = tab(new TFile(), "");
	assert.equal((await insert(note, view, [], ["[[1]]"], "")).disk, "[[1]]");
	assert.equal((await insert(note, view, [], ["[[1]]"], "a\n")).disk, "a\n[[1]]");
});

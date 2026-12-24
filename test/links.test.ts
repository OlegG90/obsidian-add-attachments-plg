import { strict as assert } from "node:assert";
import { test } from "node:test";
import { Editor, TFile } from "obsidian";
import { buildLink, insertLinks } from "../src/linkInserter";
import { fakeApp } from "./vault";

function link(path: string): string {
	const app = fakeApp([path]);
	return buildLink(app, app.vault.getAbstractFileByPath(path) as TFile, "dir/Note.md");
}

/** The edits that inserting makes. */
function edits(links: string[], delimiter: string): string[] {
	const made: string[] = [];
	insertLinks({ replaceSelection: (text: string) => made.push(text) } as unknown as Editor, links, delimiter);
	return made;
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

test("a batch is one edit, with the delimiter only between links", () => {
	assert.deepEqual(edits(["a", "b", "c"], "\n"), ["a\nb\nc"]);
	assert.deepEqual(edits(["a"], "\n\n"), ["a"]);
	assert.deepEqual(edits(["a", "b"], ""), ["ab"]);
});

test("without links the selection stays as it is", () => {
	assert.deepEqual(edits([], "\n"), []);
});

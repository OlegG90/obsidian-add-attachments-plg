import { strict as assert } from "node:assert";
import { test } from "node:test";
import { AttachmentNamer, ensureFolder, parentFolder, sanitizeBaseName } from "../src/naming";
import { fakeApp } from "./vault";

/** The names a batch gets, each file saved before the next name is asked for. */
async function batch(files: string[], extensions: string[], { folder = "", note = "Note", noteFolder = "" } = {}): Promise<string[]> {
	const app = fakeApp(files, folder);
	const namer = await AttachmentNamer.create(app, `${noteFolder}${note}.md`, note);
	const paths: string[] = [];
	for (const extension of extensions) {
		const path = namer.next(app, extension);
		await app.vault.createBinary(path, new ArrayBuffer(0));
		paths.push(path);
	}
	return paths;
}

test("a note without attachments starts at 1 and counts through the batch", async () => {
	assert.deepEqual(await batch(["Note.md"], ["jpg", "png", "pdf"]), ["Note_1.jpg", "Note_2.png", "Note_3.pdf"]);
});

test("a gap is not filled: the next index follows the highest one", async () => {
	assert.deepEqual(await batch(["Note_1.jpg", "Note_3.jpg"], ["jpg", "jpg"]), ["Note_4.jpg", "Note_5.jpg"]);
	assert.deepEqual(await batch(["Note_9.jpg", "Note_10.jpg"], ["jpg"]), ["Note_11.jpg"]);
	assert.deepEqual(await batch(["Note_10.jpg", "Note_3.jpg"], ["jpg"]), ["Note_11.jpg"]);
});

test("the index is shared by all extensions", async () => {
	assert.deepEqual(await batch(["Note_2.pdf"], ["jpg"]), ["Note_3.jpg"]);
});

test("a number too long for an index is not one", async () => {
	// A timestamp with milliseconds is past the integers a number holds exactly.
	const stamp = "Note_20240115123456789.jpg";
	assert.deepEqual(await batch([stamp], ["jpg", "jpg"]), ["Note_1.jpg", "Note_2.jpg"]);
	assert.deepEqual(await batch([stamp, "Note_4.jpg"], ["jpg", "jpg"]), ["Note_5.jpg", "Note_6.jpg"]);
	// The longest one that counts still leaves room to go on.
	assert.deepEqual(await batch(["Note_999999999999999.jpg"], ["jpg", "jpg"]), ["Note_1000000000000000.jpg", "Note_1000000000000001.jpg"]);
});

test("names that differ only in case count: on Windows they are the same file", async () => {
	assert.deepEqual(await batch(["note_1.jpg", "NOTE_2.JPG"], ["jpg"]), ["Note_3.jpg"]);
	assert.deepEqual(await batch(["note_1"], ["", "jpg"]), ["Note_2", "Note_3.jpg"]);
	assert.deepEqual(await batch(["ніж_1.jpg"], ["jpg"], { note: "Ніж" }), ["Ніж_2.jpg"]);
});

test("files of other notes don't count", async () => {
	const others = ["Other_7.jpg", "My Note_8.jpg", "Note_9_1.jpg", "Note_x.jpg", "Note.jpg", "sub/Note_5.jpg", "Note_6/a.jpg"];
	assert.deepEqual(await batch(others, ["jpg"]), ["Note_1.jpg"]);
});

test("signs of a regular expression in a note's name are plain text", async () => {
	assert.deepEqual(await batch(["C++_(v1.0)_4.png", "C++_(v1x0)_9.png"], ["png"], { note: "C++ (v1.0)" }), ["C++_(v1.0)_5.png"]);
});

test("attachments go to the folder that Obsidian names, and are counted there", async () => {
	const files = ["Note_7.jpg", "files/img/Note_2.jpg"];
	assert.deepEqual(await batch(files, ["jpg"], { folder: "files/img" }), ["files/img/Note_3.jpg"]);
	assert.deepEqual(await batch(files, ["jpg"], { folder: "new" }), ["new/Note_1.jpg"]);
	const beside = { folder: "./", noteFolder: "files/img/" };
	assert.deepEqual(await batch(files, ["jpg"], beside), ["files/img/Note_3.jpg"]);
});

test("a path taken after the batch began is skipped", async () => {
	const app = fakeApp(["Note_1.jpg"]);
	const namer = await AttachmentNamer.create(app, "Note.md", "Note");
	await app.vault.createBinary("Note_2.jpg", new ArrayBuffer(0));
	await app.vault.createBinary("Note_3.jpg", new ArrayBuffer(0));
	assert.equal(namer.next(app, "jpg"), "Note_4.jpg");
	assert.equal(namer.next(app, "jpg"), "Note_5.jpg");
});

test("a file without an extension gets none, and never an existing name", async () => {
	assert.deepEqual(await batch(["Note_1"], ["", ""]), ["Note_2", "Note_3"]);
});

test("a note's name becomes a safe prefix", () => {
	assert.equal(sanitizeBaseName("Ніж: мій  перший"), "Ніж_мій_перший");
	assert.equal(sanitizeBaseName(' a<>:"/\\|?*b '), "ab");
	assert.equal(sanitizeBaseName("???"), "attachment");
});

test("the folder of a path", () => {
	assert.equal(parentFolder("a/b/c.md"), "a/b");
	assert.equal(parentFolder("c.md"), "");
});

test("a missing folder is created, one that exists is no error", async () => {
	const app = fakeApp(["old/a.md"]);
	await ensureFolder(app, "old");
	await ensureFolder(app, "");
	await ensureFolder(app, "new");
	assert.ok(app.vault.getAbstractFileByPath("new"));
	// Created by another call between the look and the creation.
	app.vault.getAbstractFileByPath = () => null;
	await ensureFolder(app, "new");
});

import { strict as assert } from "node:assert";
import { test } from "node:test";
import { App, PluginManifest } from "obsidian";
import AddAttachmentPlugin from "../src/main";
import { DEFAULT_SETTINGS as LIVE_DEFAULTS } from "../src/settings";

// A copy, so that a load which changes the defaults themselves is noticed.
const DEFAULT_SETTINGS = { ...LIVE_DEFAULTS };

/** Loads the settings from `stored`; returns them and every state that was saved. */
async function load(stored: unknown) {
	const plugin = new AddAttachmentPlugin({} as App, {} as PluginManifest);
	const saved: unknown[] = [];
	plugin.loadData = async () => structuredClone(stored);
	plugin.saveData = async (data) => void saved.push(structuredClone(data));
	await plugin.loadSettings();
	return { settings: plugin.settings, saved };
}

test("a new install gets the defaults and writes nothing", async () => {
	assert.deepEqual(await load(null), { settings: DEFAULT_SETTINGS, saved: [] });
});

test("stored values win, missing ones get the default", async () => {
	const { settings, saved } = await load({ renameFiles: false, linkDelimiter: "" });
	assert.deepEqual(settings, { ...DEFAULT_SETTINGS, renameFiles: false, linkDelimiter: "" });
	assert.deepEqual(saved, []);
	assert.deepEqual(LIVE_DEFAULTS, DEFAULT_SETTINGS);
});

test("jpegQuality from before 0.5.0 becomes imageQuality, once", async () => {
	const { settings, saved } = await load({ jpegQuality: 0.5, resizeThreshold: 800 });
	const expected = { ...DEFAULT_SETTINGS, imageQuality: 0.5, resizeThreshold: 800 };
	assert.deepEqual(settings, expected);
	assert.deepEqual(saved, [expected]);
	assert.deepEqual(await load(saved[0]), { settings: expected, saved: [] });
});

test("a newer imageQuality is not replaced by the old key", async () => {
	const { settings } = await load({ jpegQuality: 0.5, imageQuality: 0.9 });
	assert.deepEqual(settings, { ...DEFAULT_SETTINGS, imageQuality: 0.9 });
});

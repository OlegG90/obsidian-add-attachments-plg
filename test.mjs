// Runs the tests in test/ with Node's own runner. esbuild bundles them first, as
// it does the plugin; `obsidian` has only types outside the app, so the classes
// that the tested modules use are empty here.
import esbuild from "esbuild";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL(".", import.meta.url));
const entries = readdirSync(join(root, "test"), { withFileTypes: true });
// Only this folder is read, so a test in a subfolder would silently not run.
if (entries.some((entry) => entry.isDirectory())) throw new Error("test/ must not have subfolders");
const names = entries.map((entry) => entry.name).filter((name) => name.endsWith(".test.ts"));
// Without this an empty folder would pass.
if (!names.length) throw new Error("no tests in test/");

const obsidianStub = {
	name: "obsidian-stub",
	setup(build) {
		build.onResolve({ filter: /^obsidian$/ }, () => ({ path: "obsidian", namespace: "stub" }));
		build.onLoad({ filter: /.*/, namespace: "stub" }, () => ({
			contents: ["MarkdownView", "Notice", "Plugin", "PluginSettingTab", "TExternalFile", "TFile", "TFolder"]
				.map((name) => `export class ${name} {}`)
				.join("\n"),
		}));
	},
};

const outdir = mkdtempSync(join(tmpdir(), "add-attachment-test-"));
try {
	await esbuild.build({
		absWorkingDir: root,
		entryPoints: names.map((name) => join("test", name)),
		bundle: true,
		platform: "node",
		format: "cjs",
		outExtension: { ".js": ".cjs" },
		sourcemap: "inline",
		plugins: [obsidianStub],
		logLevel: "warning",
		outdir,
	});
	const files = names.map((name) => join(outdir, name.replace(/\.ts$/, ".cjs")));
	// Node's own time limit can't stop a loop without an end, so this one does. One process
	// for all the tests: a child of it would stay behind and run on.
	const args = ["--enable-source-maps", "--test", "--test-isolation=none", ...files];
	const run = spawnSync(process.execPath, args, { stdio: "inherit", timeout: 60_000, killSignal: "SIGKILL" });
	if (run.error) console.error(`[test] ${run.error.message}`);
	process.exitCode = run.status ?? 1;
} finally {
	rmSync(outdir, { recursive: true, force: true });
}

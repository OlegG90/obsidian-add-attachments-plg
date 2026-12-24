import { MarkdownView, Notice, Plugin, TExternalFile, TFile } from "obsidian";
import {
	AddAttachmentSettings,
	AddAttachmentSettingTab,
	DEFAULT_SETTINGS,
} from "./settings";
import { pickFiles } from "./attachmentPicker";
import { processFile } from "./attachmentProcessor";
import { AttachmentNamer, ensureFolder, parentFolder } from "./naming";
import { buildLink, insertLinks } from "./linkInserter";

/** "Original" mode: keep filenames as-is and never resize, ignoring saved settings. */
const RAW_OVERRIDES = { renameFiles: false, imageResizeEnabled: false } as const;

type RunMode = "normal" | "original";

/**
 * Since 1.14.4 a note can be opened from outside the vault (TExternalFile). Attachments
 * are always saved into the vault, so a link written into such a note would not resolve.
 * The class does not exist before 1.14.4, hence the typeof guard: `instanceof undefined`
 * would throw.
 */
function isOutsideVault(file: TFile): boolean {
	return typeof TExternalFile === "function" && file instanceof TExternalFile;
}

export default class AddAttachmentPlugin extends Plugin {
	settings: AddAttachmentSettings;

	async onload(): Promise<void> {
		await this.loadSettings();

		// Normal action = "paperclip" (attach). Original action = "files" (attach several
		// files as-is) — a related but distinct glyph so the two are told apart at a glance.
		this.addRibbonIcon("paperclip", "Attach files", () => void this.run("normal"));
		this.addRibbonIcon("files", "Attach original files (no rename or resize)", () =>
			void this.run("original"),
		);

		this.addCommand({
			id: "attach-files",
			name: "Attach files to current note",
			icon: "paperclip",
			editorCallback: () => void this.run("normal"),
		});

		this.addCommand({
			id: "attach-original-files",
			name: "Attach original files (keep names, no resize)",
			icon: "files",
			editorCallback: () => void this.run("original"),
		});

		this.addSettingTab(new AddAttachmentSettingTab(this.app, this));
	}

	/**
	 * The active note and its view, if attachments can go there. Otherwise shows a
	 * notice (`missingMessage` when no note is open) and returns null.
	 */
	private activeTarget(missingMessage: string): { note: TFile; view: MarkdownView } | null {
		const view = this.app.workspace.getActiveViewOfType(MarkdownView);
		if (!view?.file || !view.editor) {
			new Notice(missingMessage);
			return null;
		}
		if (isOutsideVault(view.file)) {
			new Notice(
				"Add Attachment: this note is outside the vault — attachments can only be added to vault notes.",
			);
			return null;
		}
		// The ribbon buttons bypass editorCallback, so reading mode reaches here too. Its
		// editor is not on screen and links would not land — refuse before saving anything.
		if (view.getMode() !== "source") {
			new Notice("Add Attachment: switch the note to editing mode first.");
			return null;
		}
		return { note: view.file, view };
	}

	/**
	 * Pick files, process each, save into the vault, and insert the links into the note.
	 * "original" runs with rename + resize forced off, whatever the saved settings say.
	 */
	private async run(mode: RunMode): Promise<void> {
		const settings: AddAttachmentSettings =
			mode === "original" ? { ...this.settings, ...RAW_OVERRIDES } : this.settings;

		// Require an attachable note before bothering the user with a file dialog.
		if (!this.activeTarget("Add Attachment: open a note first.")) return;

		const files = await pickFiles();
		if (files.length === 0) return;

		// Re-resolve the active note AFTER the picker: the OS dialog can stay open for a
		// long time and the user may switch notes meanwhile. The files belong to the note that
		// is active now; from here on it stays the target, whatever is opened next.
		const target = this.activeTarget("Add Attachment: no note is open — nothing inserted.");
		if (!target) return;
		const { note, view } = target;

		// Built once per batch so the running index is shared across all files.
		const namer = settings.renameFiles
			? await AttachmentNamer.create(this.app, note.path, note.basename)
			: null;

		// saved.length IS the success count, so there is no second counter to keep in
		// sync with it — a file that is not in it is failed by construction.
		const saved: TFile[] = [];
		let done = 0;
		const progress = new Notice(`Add Attachment: 0 / ${files.length}`, 0);

		// Sequential on purpose: parallel Canvas resize of several large images
		// would spike memory and block the UI thread on mobile.
		for (const file of files) {
			try {
				const processed = await processFile(file, settings);

				const targetPath = namer
					? namer.next(this.app, processed.extension)
					: await this.app.fileManager.getAvailablePathForAttachment(file.name, note.path);

				await ensureFolder(this.app, parentFolder(targetPath));
				const created = await this.app.vault.createBinary(targetPath, processed.data);
				if (!(created instanceof TFile)) {
					// The API promises a TFile; route anything else through the failure log.
					throw new Error(`vault returned no file for ${targetPath}`);
				}
				saved.push(created);
			} catch (e) {
				console.error("[add-attachment] failed for", file.name, e);
			}
			done++;
			const pending = done - saved.length;
			progress.setMessage(
				`Add Attachment: ${done} / ${files.length}${pending ? ` (${pending} failed)` : ""}`,
			);
		}

		const failed = files.length - saved.length;
		const failures = failed ? `, ${failed} failed` : "";
		const label = mode === "original" ? "original " : "";
		try {
			// Built only now: the note may have been moved meanwhile, and a relative link
			// depends on its folder. One edit for the whole batch.
			const links = saved.map((file) => buildLink(this.app, file, note.path));
			const where = await insertLinks(this.app, view, note, links, settings.linkDelimiter);
			const place = where === "end" && saved.length ? ` Links are at the end of "${note.basename}".` : "";

			// Obsidian times this notice out itself — no timer of ours to leak or cancel.
			new Notice(
				`Add Attachment: ${saved.length} ${label}added${failures}.${place}`,
				5000,
			);
		} catch (e) {
			// The note may be gone by now. The files are saved, so say that only the links are missing.
			console.error("[add-attachment] links not inserted into", note.path, e);
			new Notice(
				`Add Attachment: ${saved.length} ${label}saved${failures}, but the links could not be inserted into "${note.basename}".`,
				10000,
			);
		} finally {
			// The progress notice is persistent (timeout 0), so always take it down.
			progress.hide();
		}
	}

	async loadSettings(): Promise<void> {
		const raw = ((await this.loadData()) ?? {}) as Record<string, unknown>;

		// 0.5.0 renamed jpegQuality -> imageQuality (it also applies to webp).
		// Carry the old value over so upgrading doesn't silently reset the setting.
		let migrated = false;
		if (typeof raw.jpegQuality === "number") {
			if (raw.imageQuality === undefined) raw.imageQuality = raw.jpegQuality;
			delete raw.jpegQuality;
			migrated = true;
		}

		this.settings = Object.assign({}, DEFAULT_SETTINGS, raw);
		if (migrated) await this.saveSettings();
	}

	async saveSettings(): Promise<void> {
		await this.saveData(this.settings);
	}
}

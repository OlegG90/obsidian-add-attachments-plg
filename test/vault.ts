import { App, TFile, TFolder } from "obsidian";

/**
 * A made-up vault in memory with only what naming.ts and linkInserter.ts call.
 * `paths` are its files; `attachmentFolder` is where Obsidian would put attachments,
 * "./" for the folder of the note. A link names the note it is written for.
 */
export function fakeApp(paths: string[], attachmentFolder = ""): App {
	const root = new TFolder();
	root.children = [];
	const entries = new Map<string, TFile | TFolder>();

	const folderAt = (path: string): TFolder => {
		if (!path) return root;
		const known = entries.get(path);
		if (known instanceof TFolder) return known;
		const folder = new TFolder();
		folder.children = [];
		add(path, folder);
		return folder;
	};
	const add = (path: string, entry: TFile | TFolder) => {
		const slash = path.lastIndexOf("/");
		entry.path = path;
		entry.name = path.slice(slash + 1);
		entries.set(path, entry);
		folderAt(path.slice(0, Math.max(slash, 0))).children.push(entry);
	};
	const addFile = (path: string): TFile => {
		// As the real vault: an existing file is never replaced.
		if (entries.has(path)) throw new Error("File already exists.");
		const file = new TFile();
		add(path, file);
		file.extension = file.name.includes(".") ? file.name.slice(file.name.lastIndexOf(".") + 1) : "";
		return file;
	};
	paths.forEach(addFile);

	return {
		vault: {
			getRoot: () => root,
			getAbstractFileByPath: (path: string) => entries.get(path) ?? null,
			createBinary: async (path: string) => addFile(path),
			createFolder: async (path: string) => {
				if (entries.has(path)) throw new Error("Folder already exists.");
				return folderAt(path);
			},
		},
		fileManager: {
			getAvailablePathForAttachment: async (name: string, notePath: string) => {
				const folder = attachmentFolder === "./" ? notePath.slice(0, Math.max(notePath.lastIndexOf("/"), 0)) : attachmentFolder;
				return folder ? `${folder}/${name}` : name;
			},
			generateMarkdownLink: (file: TFile, notePath: string) => `[[${file.path}]] in ${notePath}`,
		},
	} as unknown as App;
}

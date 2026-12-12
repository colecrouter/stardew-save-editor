import {
	normalisePath,
	type PlayStationEntry,
	readZipEntries,
} from "./playstation-save.ts";

// Browser-side collection of what the user dropped or picked. The PlayStation
// panel accepts a ZIP, a whole folder (drag and drop or folder picker) or loose
// files, and turns all of them into the same list of path + bytes entries.

// Encrypted disk images are tens of megabytes and can't be opened in the browser
// anyway. Recording their path without reading them keeps folder drops fast while
// still letting the analyser pair each image with its sealed key.
const largestReadFile = 32 * 1024 * 1024;

async function entryFromFile(
	file: File,
	path: string,
): Promise<PlayStationEntry> {
	const bytes =
		file.size > largestReadFile
			? new Uint8Array()
			: new Uint8Array(await file.arrayBuffer());
	return { path: normalisePath(path), bytes };
}

/** Expand picked files: ZIPs are unpacked, folder picks keep their relative paths. */
export async function entriesFromFiles(
	files: Iterable<File>,
): Promise<PlayStationEntry[]> {
	const entries: PlayStationEntry[] = [];
	for (const file of files) {
		if (/\.zip$/i.test(file.name))
			entries.push(...readZipEntries(new Uint8Array(await file.arrayBuffer())));
		// webkitRelativePath is set by folder pickers and empty for single files.
		else
			entries.push(
				await entryFromFile(
					file,
					file.webkitRelativePath === "" ? file.name : file.webkitRelativePath,
				),
			);
	}
	return entries;
}

/** Read a drop, walking dropped folders recursively where the browser allows it. */
export async function entriesFromDrop(
	transfer: DataTransfer,
): Promise<PlayStationEntry[]> {
	// Folder access needs the entry API, and its items must be captured before the
	// first await: the browser empties the DataTransfer once the event returns.
	const roots = [...transfer.items]
		.map((item) => item.webkitGetAsEntry())
		.filter((entry): entry is FileSystemEntry => entry !== null);
	if (roots.length === 0) return entriesFromFiles(transfer.files);

	const files: { file: File; path: string }[] = [];
	for (const root of roots) await collect(root, files);
	const entries: PlayStationEntry[] = [];
	for (const { file, path } of files) {
		if (/\.zip$/i.test(file.name))
			entries.push(...readZipEntries(new Uint8Array(await file.arrayBuffer())));
		else entries.push(await entryFromFile(file, path));
	}
	return entries;
}

async function collect(
	entry: FileSystemEntry,
	into: { file: File; path: string }[],
): Promise<void> {
	if (isFileEntry(entry)) {
		const file = await new Promise<File>((resolve, reject) => {
			entry.file(resolve, reject);
		});
		// fullPath starts with "/" and includes the dropped folder's own name.
		into.push({ file, path: entry.fullPath });
		return;
	}
	if (!isDirectoryEntry(entry)) return;
	const reader = entry.createReader();
	// readEntries returns at most ~100 entries per call; keep reading until empty.
	for (;;) {
		const batch = await new Promise<FileSystemEntry[]>((resolve, reject) => {
			reader.readEntries(resolve, reject);
		});
		if (batch.length === 0) break;
		for (const child of batch) await collect(child, into);
	}
}

// The entry API reports its kind through isFile/isDirectory flags.
function isFileEntry(entry: FileSystemEntry): entry is FileSystemFileEntry {
	return entry.isFile;
}
function isDirectoryEntry(
	entry: FileSystemEntry,
): entry is FileSystemDirectoryEntry {
	return entry.isDirectory;
}

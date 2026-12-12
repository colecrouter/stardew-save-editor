import { strFromU8, strToU8, unzipSync, zipSync, zlibSync } from "fflate";

// PlayStation 4 exports reach the editor in one of two shapes:
//
// 1. Encrypted, straight off a console's "Copy to USB":
//      PS4/SAVEDATA/<account id>/<title id>/SAVEDATA00      (encrypted disk image)
//      PS4/SAVEDATA/<account id>/<title id>/SAVEDATA00.bin  (96-byte sealed key)
//    Only a jailbroken console can open these: the sealed key is unwrapped by the
//    console's security processor, so the browser can only recognise and describe them.
//
// 2. Decrypted, from GarlicSaves, Apollo or a similar tool:
//      SAVEDATA00/sce_sys/param.sfo                    (title and account metadata)
//      SAVEDATA00/<Farm>_<id>/<Farm>_<id>              (zlib-compressed save XML)
//      SAVEDATA00/<Farm>_<id>/SaveGameInfo             (uncompressed farmer XML)
//    Every farm on the console shares the one SAVEDATA00 container, so the user
//    picks which farm folder to edit, and the edited container goes back intact.

/** One file from a dropped folder or ZIP, addressed by its "/"-separated path. */
export interface PlayStationEntry {
	path: string;
	bytes: Uint8Array;
}

/** What the farm picker shows for each farm folder in a decrypted container. */
export interface PlayStationFarm {
	/** Folder and main save name, such as "Wookies_424124652". */
	folder: string;
	farmName: string | undefined;
	farmerName: string | undefined;
	money: number | undefined;
	season: string | undefined;
	day: number | undefined;
	year: number | undefined;
	/** Derived from the save's unique ID; see createdFromUniqueId. */
	created: Date | undefined;
}

export interface EncryptedPlayStationSave {
	titleId: string;
	accountId: string;
	saveName: string;
	/** Sealed key revision; the console decrypting it needs a firmware at least this new. */
	keyset: number;
}

export type PlayStationAnalysis =
	| { kind: "encrypted"; saves: EncryptedPlayStationSave[] }
	| {
			kind: "decrypted";
			/** Path prefix of the container root, ending in "/" (or "" when files sit at the top). */
			root: string;
			titleId: string | undefined;
			accountId: string | undefined;
			farms: PlayStationFarm[];
			entries: PlayStationEntry[];
	  }
	| { kind: "unrecognised"; reason: string };

// Stardew stores seasons as 0-3 in SaveGameInfo's seasonForSaveGame.
const seasons = ["Spring", "Summer", "Fall", "Winter"] as const;

// The game names new saves after uniqueIDForThisGame, which it sets to the whole
// seconds elapsed since this date (UTC) when the farm is created. Reading it back
// therefore gives the farm's creation time. This is an inference from the game's
// ID scheme, checked against real saves; hosts can't change it after creation.
const uniqueIdEpoch = Date.UTC(2012, 5, 22);

/** Turn a save's numeric ID back into the farm's creation time, if plausible. */
export function createdFromUniqueId(id: string): Date | undefined {
	const seconds = Number(id);
	if (!Number.isSafeInteger(seconds) || seconds <= 0) return;
	const created = new Date(uniqueIdEpoch + seconds * 1000);
	// IDs from far-future clocks or modded generators would mislabel the farm;
	// show no date rather than an obviously wrong one.
	return created.getTime() > Date.now() + 86_400_000 ? undefined : created;
}

// Stardew writes its XML with a UTF-8 byte-order mark. Keep it when decoding so
// a regenerated SaveGameInfo starts with the same bytes the game wrote.
const utf8 = new TextDecoder("utf-8", { ignoreBOM: true });
const decodeText = (bytes: Uint8Array) => utf8.decode(bytes);

/** Unpack a dropped ZIP into entries with normalised "/" paths. */
export function readZipEntries(bytes: Uint8Array): PlayStationEntry[] {
	const files = unzipSync(bytes);
	return (
		Object.entries(files)
			.map(([path, data]) => ({ path: normalisePath(path), bytes: data }))
			// Directory records carry no data and end in "/"; they add nothing.
			.filter((entry) => entry.path !== "" && !entry.path.endsWith("/"))
	);
}

/** Windows ZIPs and folder drops may use "\" or a leading "./"; store one form. */
export function normalisePath(path: string): string {
	return path.replaceAll("\\", "/").replace(/^\.?\/+/, "");
}

/** Decide which of the two export shapes the user dropped, and describe it. */
export function analysePlayStationFiles(
	entries: PlayStationEntry[],
): PlayStationAnalysis {
	// A decrypted container is identified by its metadata file. Prefer it over the
	// encrypted shape so a ZIP holding both is still editable.
	const sfo = entries.find((entry) =>
		/(^|\/)sce_sys\/param\.sfo$/i.test(entry.path),
	);
	if (sfo !== undefined) return analyseDecrypted(entries, sfo);

	const encrypted = findEncryptedSaves(entries);
	if (encrypted.length > 0) return { kind: "encrypted", saves: encrypted };

	return {
		kind: "unrecognised",
		reason:
			"No PlayStation save was found. Drop the PS4 folder from your USB export, or the ZIP from a decryption tool.",
	};
}

function analyseDecrypted(
	entries: PlayStationEntry[],
	sfo: PlayStationEntry,
): PlayStationAnalysis {
	// The container root is the folder holding sce_sys; farm folders sit beside it.
	const root = sfo.path.slice(0, sfo.path.length - "sce_sys/param.sfo".length);
	const params = readParamSfo(sfo.bytes);
	const byPath = new Map(entries.map((entry) => [entry.path, entry]));

	// A farm folder holds a main save named exactly like the folder. Matching on that
	// pair skips sce_sys, startup_preferences and any stray files a tool adds.
	const farms: PlayStationFarm[] = [];
	for (const entry of entries) {
		if (!entry.path.startsWith(root)) continue;
		const parts = entry.path.slice(root.length).split("/");
		if (parts.length !== 2) continue;
		const [folder, file] = parts;
		if (folder === undefined || folder !== file || !/_\d+$/.test(folder))
			continue;
		const info = byPath.get(`${root}${folder}/SaveGameInfo`);
		farms.push(summariseFarm(folder, info?.bytes));
	}
	if (farms.length === 0)
		return {
			kind: "unrecognised",
			reason:
				"This PlayStation save has no Stardew Valley farms in it. Check you decrypted the Stardew Valley save.",
		};
	// Stable order for the picker: the oldest farm first, then by folder name.
	// Farms without a usable date sort last.
	farms.sort((a, b) => {
		const byDate =
			(a.created?.getTime() ?? Infinity) - (b.created?.getTime() ?? Infinity);
		return byDate !== 0 && !Number.isNaN(byDate)
			? byDate
			: a.folder.localeCompare(b.folder);
	});
	return {
		kind: "decrypted",
		root,
		titleId: params.titleId,
		accountId: params.accountId,
		farms,
		entries,
	};
}

function findEncryptedSaves(
	entries: PlayStationEntry[],
): EncryptedPlayStationSave[] {
	const byPath = new Map(entries.map((entry) => [entry.path, entry]));
	const saves: EncryptedPlayStationSave[] = [];
	for (const entry of entries) {
		// Sealed keys are recognised by content, so renamed or re-rooted exports still work.
		if (!entry.path.toLowerCase().endsWith(".bin")) continue;
		const keyset = readSealedKeyset(entry.bytes);
		if (keyset === undefined) continue;
		const imagePath = entry.path.slice(0, -4);
		if (!byPath.has(imagePath)) continue;
		// The console's export layout carries the IDs in its folder names:
		// .../SAVEDATA/<16 hex account id>/<title id>/<save name>.
		const parts = imagePath.split("/");
		const saveName = parts.at(-1) ?? imagePath;
		const titleId = parts.at(-2) ?? "";
		const accountId = parts.at(-3) ?? "";
		saves.push({
			titleId,
			accountId: /^[0-9a-f]{16}$/i.test(accountId)
				? accountId.toLowerCase()
				: "",
			saveName,
			keyset,
		});
	}
	return saves;
}

/** A sealed key file is 96 bytes starting "pfsSKKey", with its keyset at byte 8. */
export function readSealedKeyset(bytes: Uint8Array): number | undefined {
	if (bytes.length !== 96) return;
	if (strFromU8(bytes.subarray(0, 8), true) !== "pfsSKKey") return;
	// Little-endian u16; the length check above guarantees both bytes exist.
	return new DataView(bytes.buffer, bytes.byteOffset, 96).getUint16(8, true);
}

/**
 * Read TITLE_ID and ACCOUNT_ID from a PlayStation param.sfo.
 * Layout: "\0PSF" magic, then key-table offset, data-table offset and entry count
 * (little-endian u32s at 8, 12, 16), then 16-byte index entries.
 */
export function readParamSfo(bytes: Uint8Array): {
	titleId: string | undefined;
	accountId: string | undefined;
} {
	const result: { titleId?: string; accountId?: string } = {};
	if (bytes.length < 20 || strFromU8(bytes.subarray(0, 4), true) !== "\0PSF")
		return { titleId: undefined, accountId: undefined };
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const keyTable = view.getUint32(8, true);
	const dataTable = view.getUint32(12, true);
	const count = view.getUint32(16, true);
	for (let index = 0; index < count; index++) {
		const at = 20 + index * 16;
		if (at + 16 > bytes.length) break;
		const keyStart = keyTable + view.getUint16(at, true);
		const length = view.getUint32(at + 4, true);
		const dataStart = dataTable + view.getUint32(at + 12, true);
		if (dataStart + length > bytes.length) continue;
		const keyEnd = bytes.indexOf(0, keyStart);
		const key = strFromU8(bytes.subarray(keyStart, keyEnd), true);
		const value = bytes.subarray(dataStart, dataStart + length);
		if (key === "TITLE_ID")
			// Strings are NUL-terminated inside their reserved space.
			result.titleId = strFromU8(value, true).replace(/\0.*$/s, "");
		else if (key === "ACCOUNT_ID" && length === 8)
			// Stored as a little-endian u64; consoles and tools show it as 16 hex digits.
			result.accountId = [...value]
				.reverse()
				.map((byte) => byte.toString(16).padStart(2, "0"))
				.join("");
	}
	return { titleId: result.titleId, accountId: result.accountId };
}

function summariseFarm(
	folder: string,
	info: Uint8Array | undefined,
): PlayStationFarm {
	const created = createdFromUniqueId(
		folder.slice(folder.lastIndexOf("_") + 1),
	);
	// Without SaveGameInfo the folder name still identifies the farm, and the
	// game itself shows no details for it either, so leave the rest blank.
	if (info === undefined)
		return {
			folder,
			farmName: folder.slice(0, folder.lastIndexOf("_")),
			farmerName: undefined,
			money: undefined,
			season: undefined,
			day: undefined,
			year: undefined,
			created,
		};
	const fields = readRootFields(decodeText(info), [
		"name",
		"farmName",
		"money",
		"seasonForSaveGame",
		"dayOfMonthForSaveGame",
		"yearForSaveGame",
	]);
	const number = (value: string | undefined) => {
		const parsed = value === undefined ? NaN : Number(value);
		return Number.isFinite(parsed) ? parsed : undefined;
	};
	const seasonIndex = number(fields.get("seasonForSaveGame"));
	return {
		folder,
		farmName: fields.get("farmName"),
		farmerName: fields.get("name"),
		money: number(fields.get("money")),
		season: seasonIndex === undefined ? undefined : seasons[seasonIndex],
		day: number(fields.get("dayOfMonthForSaveGame")),
		year: number(fields.get("yearForSaveGame")),
		created,
	};
}

/**
 * Read the text of the root element's direct children with the given names.
 * Items, quests and other nested objects reuse names like <name> and <money>,
 * so a flat search would pick the wrong value; tracking depth keeps to the farmer.
 */
export function readRootFields(
	xml: string,
	names: readonly string[],
): Map<string, string> {
	const wanted = new Set(names);
	const found = new Map<string, string>();
	const tag = /<(\/?)([A-Za-z_][\w.:-]*)[^>]*?(\/?)>/g;
	let depth = 0;
	// Start index of the content of a wanted depth-2 element we are inside.
	let open: { name: string; start: number } | undefined;
	for (let match = tag.exec(xml); match; match = tag.exec(xml)) {
		const [whole, closing = "", name = "", selfClosing = ""] = match;
		// Skip the XML declaration, comments and other non-element markup.
		if (whole.startsWith("<?") || whole.startsWith("<!")) continue;
		if (closing !== "") {
			if (open && depth === 2 && open.name === name) {
				found.set(name, decodeEntities(xml.slice(open.start, match.index)));
				open = undefined;
			}
			depth--;
		} else if (selfClosing !== "") {
			// <name /> is an empty value at this depth; nothing to open.
			if (depth === 1 && wanted.has(name) && !found.has(name))
				found.set(name, "");
		} else {
			depth++;
			// Depth 1 is the root; its direct children are at depth 2.
			if (depth === 2 && wanted.has(name) && !found.has(name))
				open = { name, start: match.index + whole.length };
		}
	}
	return found;
}

function decodeEntities(text: string): string {
	return text
		.replaceAll("&lt;", "<")
		.replaceAll("&gt;", ">")
		.replaceAll("&quot;", '"')
		.replaceAll("&apos;", "'")
		.replaceAll("&amp;", "&");
}

/**
 * Rebuild the decrypted container with one farm replaced by the edited save.
 *
 * - The main save is zlib-compressed again, as the console version stores it.
 * - SaveGameInfo is regenerated from the edited farmer so the game's load menu
 *   shows the new gold and date. It is the save's <player> element re-rooted as
 *   <Farmer>, keeping the original file's XML declaration and namespaces.
 * - Every other file, including sce_sys and the other farms, is copied unchanged,
 *   and the ZIP keeps the original paths so the encryption tool sees the same layout.
 */
export function buildPlayStationZip(
	analysis: Extract<PlayStationAnalysis, { kind: "decrypted" }>,
	folder: string,
	editedSave: Uint8Array,
): Uint8Array {
	const mainPath = `${analysis.root}${folder}/${folder}`;
	const infoPath = `${analysis.root}${folder}/SaveGameInfo`;
	if (!analysis.entries.some((entry) => entry.path === mainPath))
		throw new Error(`The farm ${folder} is not in this PlayStation save.`);

	const replaced = new Map<string, Uint8Array>();
	replaced.set(mainPath, zlibSync(editedSave));
	const originalInfo = analysis.entries.find(
		(entry) => entry.path === infoPath,
	);
	if (originalInfo !== undefined) {
		const info = rebuildSaveGameInfo(
			decodeText(originalInfo.bytes),
			decodeText(editedSave),
		);
		// If the edited save has no recognisable player, keeping the old summary is
		// safer than writing a broken one; the game only uses it for the load menu.
		if (info !== undefined) replaced.set(infoPath, strToU8(info));
	}

	const files: Record<string, [Uint8Array, { level: 0 }]> = {};
	for (const entry of analysis.entries)
		// Store without compression: the main save is already zlib data, and
		// decryption tools hand out stored ZIPs too.
		files[entry.path] = [replaced.get(entry.path) ?? entry.bytes, { level: 0 }];
	return zipSync(files);
}

/** Re-root the edited save's <player> under the original SaveGameInfo header. */
export function rebuildSaveGameInfo(
	originalInfo: string,
	editedSave: string,
): string | undefined {
	// Keep everything up to and including the original <Farmer ...> opening tag:
	// the byte-order mark, declaration and namespace attributes the game wrote.
	const farmerOpen = /<Farmer\b[^>]*>/.exec(originalInfo);
	if (farmerOpen === null) return;
	const header = originalInfo.slice(0, farmerOpen.index + farmerOpen[0].length);

	// <player> is a direct child of <SaveGame>. Its opening tag has no attributes
	// in console saves; nested farmers (farmhands) use other element names.
	const start = editedSave.indexOf("<player>");
	const end = editedSave.indexOf("</player>", start);
	if (start < 0 || end < 0) return;
	return `${header}${editedSave.slice(start + "<player>".length, end)}</Farmer>`;
}

/** The download name: the tool's own name with "_edited", so originals aren't overwritten. */
export function playStationZipName(
	analysis: Extract<PlayStationAnalysis, { kind: "decrypted" }>,
	folder: string,
): string {
	const title =
		analysis.titleId === undefined || analysis.titleId === ""
			? ""
			: `${analysis.titleId}_`;
	return `Stardew_Valley_${title}${folder}_edited.zip`;
}

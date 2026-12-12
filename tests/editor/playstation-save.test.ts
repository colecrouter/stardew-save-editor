import {
	strFromU8,
	strToU8,
	unzipSync,
	unzlibSync,
	zipSync,
	zlibSync,
} from "fflate";
import { describe, expect, it } from "vitest";

import {
	analysePlayStationFiles,
	buildPlayStationZip,
	createdFromUniqueId,
	type PlayStationEntry,
	playStationZipName,
	readRootFields,
	readSealedKeyset,
	readZipEntries,
} from "../../src/lib/editor/files/playstation/playstation-save.ts";
import { requireDefined } from "../helpers/assertions.ts";

// Synthetic stand-ins for a console export. Real exports carry the player's
// account ID and farm, so the repository only holds these hand-built shapes,
// modelled on the layout GarlicSaves produces for Stardew Valley (CUSA26625).

const account = "0123456789abcdef";

/** A minimal param.sfo with TITLE_ID and ACCOUNT_ID, laid out like the console's. */
function paramSfo(titleId: string, accountHex: string): Uint8Array {
	const keys = strToU8("ACCOUNT_ID\0TITLE_ID\0");
	const title = new Uint8Array(12);
	title.set(strToU8(titleId));
	// ACCOUNT_ID is a little-endian u64.
	const accountBytes = Uint8Array.from(
		accountHex.match(/../g)?.map((pair) => parseInt(pair, 16)) ?? [],
	).reverse();
	const keyTable = 20 + 2 * 16;
	const dataTable = keyTable + keys.length;
	const bytes = new Uint8Array(dataTable + 8 + title.length);
	const view = new DataView(bytes.buffer);
	bytes.set(strToU8("\0PSF"));
	view.setUint32(4, 0x101, true);
	view.setUint32(8, keyTable, true);
	view.setUint32(12, dataTable, true);
	view.setUint32(16, 2, true);
	// Index entries: key offset, format, length, max length, data offset.
	const entry = (
		at: number,
		key: number,
		format: number,
		length: number,
		data: number,
	) => {
		view.setUint16(at, key, true);
		view.setUint16(at + 2, format, true);
		view.setUint32(at + 4, length, true);
		view.setUint32(at + 8, length, true);
		view.setUint32(at + 12, data, true);
	};
	entry(20, 0, 0x0004, 8, 0);
	entry(36, "ACCOUNT_ID\0".length, 0x0204, title.length, 8);
	bytes.set(keys, keyTable);
	bytes.set(accountBytes, dataTable);
	bytes.set(title, dataTable + 8);
	return bytes;
}

/** SaveGameInfo with a nested item that reuses <name>, as real farmers do. */
function saveGameInfo(farmer: string, farm: string, money: number): string {
	return (
		'﻿<?xml version="1.0" encoding="utf-8"?><Farmer xmlns:xsd="http://www.w3.org/2001/XMLSchema" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">' +
		`<name>${farmer}</name><items><Item><name>Parsnip</name><money>1</money></Item></items>` +
		`<farmName>${farm}</farmName><dayOfMonthForSaveGame>18</dayOfMonthForSaveGame>` +
		`<seasonForSaveGame>2</seasonForSaveGame><yearForSaveGame>11</yearForSaveGame>` +
		`<money>${money}</money></Farmer>`
	);
}

function mainSave(farmer: string, money: number): string {
	return `﻿<?xml version="1.0" encoding="utf-8"?><SaveGame><player><name>${farmer}</name><money>${money}</money></player><year>11</year></SaveGame>`;
}

function decryptedContainer(): PlayStationEntry[] {
	const farm = (folder: string, farmer: string, money: number) => [
		{
			path: `SAVEDATA00/${folder}/${folder}`,
			bytes: zlibSync(strToU8(mainSave(farmer, money))),
		},
		{
			path: `SAVEDATA00/${folder}/SaveGameInfo`,
			bytes: strToU8(saveGameInfo(farmer, "Wookies", money)),
		},
	];
	return [
		{
			path: "SAVEDATA00/startup_preferences",
			bytes: strToU8("<StartupPreferences />"),
		},
		{
			path: "SAVEDATA00/sce_sys/param.sfo",
			bytes: paramSfo("CUSA26625", account),
		},
		{ path: "SAVEDATA00/sce_sys/keystone", bytes: new Uint8Array(96).fill(7) },
		// The newer farm is listed first to show the picker orders by creation.
		...farm("Wookies_450650579", "Frog", 11124),
		...farm("Wookies_424124652", "Stella", 5945947),
	];
}

function sealedKey(keyset: number): Uint8Array {
	const bytes = new Uint8Array(96);
	bytes.set(strToU8("pfsSKKey"));
	bytes[8] = keyset;
	return bytes;
}

describe("PlayStation save recognition", () => {
	it("lists every farm in a decrypted container with its picker details", () => {
		const analysis = analysePlayStationFiles(decryptedContainer());
		expect(analysis.kind).toBe("decrypted");
		if (analysis.kind !== "decrypted") return;
		expect(analysis.root).toBe("SAVEDATA00/");
		expect(analysis.titleId).toBe("CUSA26625");
		expect(analysis.accountId).toBe(account);
		// Oldest farm first; nested <name>/<money> inside items must not leak in.
		expect(
			analysis.farms.map((farm) => [farm.folder, farm.farmerName, farm.money]),
		).toEqual([
			["Wookies_424124652", "Stella", 5945947],
			["Wookies_450650579", "Frog", 11124],
		]);
		expect(analysis.farms[0]).toMatchObject({
			farmName: "Wookies",
			season: "Fall",
			day: 18,
			year: 11,
			created: new Date("2025-11-29T20:24:12Z"),
		});
	});

	it("reads a ZIP from a decryption tool, whatever its path separators", () => {
		const files = Object.fromEntries(
			decryptedContainer().map((entry) => [
				entry.path.replaceAll("/", "\\"),
				entry.bytes,
			]),
		);
		const analysis = analysePlayStationFiles(readZipEntries(zipSync(files)));
		expect(analysis.kind === "decrypted" && analysis.farms.length).toBe(2);
	});

	it("recognises an encrypted USB export and reports its IDs and key set", () => {
		const base = `PS4/SAVEDATA/${account}/CUSA26625/SAVEDATA00`;
		const analysis = analysePlayStationFiles([
			{ path: base, bytes: new Uint8Array() },
			{ path: `${base}.bin`, bytes: sealedKey(10) },
		]);
		expect(analysis).toEqual({
			kind: "encrypted",
			saves: [
				{
					titleId: "CUSA26625",
					accountId: account,
					saveName: "SAVEDATA00",
					keyset: 10,
				},
			],
		});
	});

	it("ignores look-alike files and explains what it expected", () => {
		expect(readSealedKeyset(new Uint8Array(96))).toBeUndefined();
		const analysis = analysePlayStationFiles([
			{ path: "Farm_123/Farm_123", bytes: strToU8("<SaveGame />") },
			{ path: "notes.bin", bytes: sealedKey(10) },
		]);
		expect(analysis.kind).toBe("unrecognised");
	});

	it("reads only the root element's direct children", () => {
		const fields = readRootFields(
			"<Farmer><items><Item><name>Hoe</name></Item></items><name>A &amp; B</name><empty /></Farmer>",
			["name", "empty"],
		);
		expect(fields.get("name")).toBe("A & B");
		expect(fields.get("empty")).toBe("");
	});

	it("dates a farm from its save ID, and refuses impossible dates", () => {
		expect(createdFromUniqueId("0")).toBeUndefined();
		expect(createdFromUniqueId("99999999999")).toBeUndefined();
		expect(createdFromUniqueId("1")).toEqual(new Date("2012-06-22T00:00:01Z"));
	});
});

describe("PlayStation container rebuild", () => {
	it("replaces only the edited farm, recompressing it and refreshing its SaveGameInfo", () => {
		const entries = decryptedContainer();
		const analysis = analysePlayStationFiles(entries);
		if (analysis.kind !== "decrypted")
			throw new Error("expected a decrypted container");
		const folder = "Wookies_450650579";

		const zip = unzipSync(
			buildPlayStationZip(analysis, folder, strToU8(mainSave("Frog", 99999))),
		);

		// Same files and paths as the tool produced.
		expect(Object.keys(zip).sort()).toEqual(
			entries.map((entry) => entry.path).sort(),
		);
		const main = requireDefined(zip[`SAVEDATA00/${folder}/${folder}`]);
		expect(strFromU8(unzlibSync(main))).toContain("<money>99999</money>");
		// The load menu summary follows the edit and keeps the original header.
		const info = new TextDecoder("utf-8", { ignoreBOM: true }).decode(
			requireDefined(zip[`SAVEDATA00/${folder}/SaveGameInfo`]),
		);
		expect(info).toBe(
			'﻿<?xml version="1.0" encoding="utf-8"?><Farmer xmlns:xsd="http://www.w3.org/2001/XMLSchema" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><name>Frog</name><money>99999</money></Farmer>',
		);
		// The other farm and the console metadata are byte-for-byte unchanged.
		for (const path of [
			"SAVEDATA00/sce_sys/param.sfo",
			"SAVEDATA00/sce_sys/keystone",
			"SAVEDATA00/Wookies_424124652/Wookies_424124652",
			"SAVEDATA00/Wookies_424124652/SaveGameInfo",
		])
			expect(zip[path]).toEqual(
				entries.find((entry) => entry.path === path)?.bytes,
			);
		expect(playStationZipName(analysis, folder)).toBe(
			"Stardew_Valley_CUSA26625_Wookies_450650579_edited.zip",
		);
	});

	it("keeps the old SaveGameInfo when the edited save has no player", () => {
		const entries = decryptedContainer();
		const analysis = analysePlayStationFiles(entries);
		if (analysis.kind !== "decrypted")
			throw new Error("expected a decrypted container");
		const folder = "Wookies_450650579";
		const zip = unzipSync(
			buildPlayStationZip(analysis, folder, strToU8("<SaveGame />")),
		);
		expect(zip[`SAVEDATA00/${folder}/SaveGameInfo`]).toEqual(
			entries.find(
				(entry) => entry.path === `SAVEDATA00/${folder}/SaveGameInfo`,
			)?.bytes,
		);
		expect(() =>
			buildPlayStationZip(analysis, "Missing_1", new Uint8Array()),
		).toThrow("The farm Missing_1 is not in this PlayStation save.");
	});
});

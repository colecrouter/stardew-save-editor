import { fireEvent, render, waitFor, within } from "@testing-library/svelte";
import { strToU8, unzipSync, unzlibSync, zipSync, zlibSync } from "fflate";
import { expect, it, vi } from "vitest";

import * as downloads from "../../src/lib/editor/files/downloadSave";
import { SaveProcessingSync } from "../../src/lib/editor/files/save-processing.ts";
import EditorApp from "../../src/lib/editor/workspace/EditorApp.svelte";
import { requireDefined } from "../helpers/assertions.ts";
import {
	exportDocument,
	tinyEditorFixture,
} from "../helpers/editor-document.ts";

// The PlayStation route end to end: a decrypted container goes in through the
// front-page panel, one farm opens in the normal editor, and "Download for PS4"
// returns the whole container with that farm replaced.

const fixtureXml = exportDocument(tinyEditorFixture());
const folder = "Farm_424124652";

function container(): Uint8Array {
	const info =
		'﻿<?xml version="1.0" encoding="utf-8"?><Farmer xmlns:xsd="http://www.w3.org/2001/XMLSchema" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">' +
		"<name>Host</name><farmName>Farm</farmName><money>10</money>" +
		"<seasonForSaveGame>0</seasonForSaveGame><dayOfMonthForSaveGame>1</dayOfMonthForSaveGame>" +
		"<yearForSaveGame>1</yearForSaveGame></Farmer>";
	// A param.sfo header with no entries is enough for recognition.
	const sfo = new Uint8Array(20);
	sfo.set(strToU8("\0PSF"));
	return zipSync({
		"SAVEDATA00/sce_sys/param.sfo": sfo,
		[`SAVEDATA00/${folder}/${folder}`]: zlibSync(strToU8(fixtureXml)),
		[`SAVEDATA00/${folder}/SaveGameInfo`]: strToU8(info),
	});
}

it("opens a farm from a decrypted PS4 container and downloads it back for encryption", async () => {
	const write = vi.fn<(blob: Blob) => Promise<boolean>>(() =>
		Promise.resolve(true),
	);
	vi.mocked(downloads.chooseSaveDestination).mockResolvedValue({ write });
	const page = render(EditorApp, { processingLayer: SaveProcessingSync });
	try {
		await fireEvent.change(page.getByLabelText("Choose ZIP"), {
			target: {
				files: [new File([new Uint8Array(container())], "decrypted.zip")],
			},
		});
		// The picker shows what the farm's SaveGameInfo says.
		const row = (await page.findByText("Farm Farm")).closest("tr");
		const farm = within(requireDefined(row));
		farm.getByText("10g");
		farm.getByText("Spring 1, Year 1");

		await fireEvent.click(
			farm.getByRole("button", { name: /^Edit Farm Farm/ }),
		);
		await fireEvent.click(
			await page.findByRole("button", { name: "Download for PS4" }),
		);

		await waitFor(() => expect(write).toHaveBeenCalledOnce());
		expect(downloads.chooseSaveDestination).toHaveBeenCalledWith(
			`Stardew_Valley_${folder}_edited.zip`,
			expect.any(AbortSignal),
			"download",
		);
		const blob = requireDefined(write.mock.calls[0])[0];
		const files = unzipSync(new Uint8Array(await blob.arrayBuffer()));
		expect(Object.keys(files).sort()).toEqual([
			`SAVEDATA00/${folder}/${folder}`,
			`SAVEDATA00/${folder}/SaveGameInfo`,
			"SAVEDATA00/sce_sys/param.sfo",
		]);
		// The farm goes back zlib-compressed, as the console stores it.
		const saved = new TextDecoder().decode(
			unzlibSync(requireDefined(files[`SAVEDATA00/${folder}/${folder}`])),
		);
		expect(saved).toContain("<SaveGame");
		await page.findByText(/Next, encrypt it/);
	} finally {
		page.unmount();
		vi.mocked(downloads.chooseSaveDestination).mockReset();
	}
});

it("explains that an encrypted export must be decrypted first", async () => {
	const key = new Uint8Array(96);
	key.set(strToU8("pfsSKKey"));
	key[8] = 10;
	const base = "PS4/SAVEDATA/0123456789abcdef/CUSA26625/SAVEDATA00";
	const page = render(EditorApp, { processingLayer: SaveProcessingSync });
	try {
		await fireEvent.change(page.getByLabelText("Choose ZIP"), {
			target: {
				files: [
					new File(
						[
							new Uint8Array(
								zipSync({ [base]: new Uint8Array(16), [`${base}.bin`]: key }),
							),
						],
						"usb.zip",
					),
				],
			},
		});
		await page.findByText("This save is still encrypted");
		// The account ID and key set are what the decryption tool asks about.
		expect(page.getByText("0123456789abcdef").tagName).toBe("CODE");
		expect(page.getByText(/key set 10/).textContent).toContain("CUSA26625");
		// Nothing can be edited until the user brings the decrypted copy.
		expect(page.queryByRole("button", { name: /^Edit / })).toBeNull();
	} finally {
		page.unmount();
	}
});

vi.mock("../../src/lib/editor/files/downloadSave", { spy: true });

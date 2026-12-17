import { get } from "svelte/store";
import { expect, it } from "vitest";

import { editorResources } from "../../../src/lib/editor/session/editor-model.ts";
import { parser } from "../helpers/codec.ts";
import { fullSaveXml } from "../helpers/full-save.ts";
import { importTestSave } from "../helpers/import-save.ts";

const parseBytes = (bytes: Uint8Array) =>
	parser.parse(new TextDecoder().decode(bytes));

it("calendar import/view/export preserves the full document before any edit", async () => {
	const bytes = new TextEncoder().encode(fullSaveXml);
	const opened = await importTestSave(
		bytes,
		{},
		{ includeProofs: true, validateExport: false },
	);
	try {
		expect(get(opened.model.view)?.net).toEqual([]);
		expect(parseBytes(await opened.model.export())).toEqual(parseBytes(bytes));
		expect(get(opened.model.view)?.entries).toEqual([]);
	} finally {
		await opened.close();
	}
	expect(editorResources()).toEqual({ models: 0, registries: 0, streams: 0 });
});

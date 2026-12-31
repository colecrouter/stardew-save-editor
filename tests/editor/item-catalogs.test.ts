import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, it } from "vitest";

import { catalogDirectory } from "../../tools/localized-inputs.mts";

it("requires canonical catalog names and imports exports with extra languages directly", () => {
	const source = mkdtempSync(join(tmpdir(), "item-catalogs-"));
	const write = (name: string, value = '{"wood":"Wood"}') =>
		writeFileSync(join(source, name + ".json"), value);

	try {
		// An older dump has no English suffix and may contain extra languages.
		write("item-descriptions", '{"wood":"legacy"}');
		write("item-names-en");
		write("item-names-de");
		write("item-names-fr");
		const locales = ["en", "de"];
		expect(() => catalogDirectory(source, locales)).toThrow(
			"item-descriptions-en.json",
		);
		write("item-descriptions-en");
		expect(() => catalogDirectory(source, locales)).toThrow(
			"item-descriptions-de.json",
		);
		write("item-descriptions-de", "{}");
		expect(() => catalogDirectory(source, locales)).toThrow(
			"Invalid localized item catalog",
		);
		write("item-descriptions-de", '{"wood":"  "}');
		expect(() => catalogDirectory(source, locales)).toThrow(
			"Invalid localized item catalog",
		);
		write("item-descriptions-de", '{"stone":"Stein"}');
		expect(() => catalogDirectory(source, locales)).toThrow(
			/item-descriptions-de.json.*missing.*wood.*extra.*stone/,
		);
		write("item-descriptions-de");
		expect(catalogDirectory(source, locales)).toBe(source);
	} finally {
		rmSync(source, { recursive: true, force: true });
	}
});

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
			"Invalid localized catalog",
		);
		write("item-descriptions-de", '{"wood":"  "}');
		expect(() => catalogDirectory(source, locales)).toThrow(
			"Invalid localized catalog",
		);
		write("item-descriptions-de", '{"stone":"Stein"}');
		expect(() => catalogDirectory(source, locales)).toThrow(
			/item-descriptions-de.json.*missing.*wood.*extra.*stone/,
		);
		write("item-descriptions-de");
		// Locations are complete, while English overlay data is already in the source records.
		write("location-names-en");
		write("location-names-de");
		expect(() => catalogDirectory(source, locales)).toThrow(
			"achievement-text-de.json",
		);
		write(
			"achievement-text-de",
			'{"1":{"name":"Preis","description":"Beschreibung"}}',
		);
		write("bundle-names-de");
		write(
			"quest-text-de",
			'{"1":{"title":"Titel","description":"Beschreibung"}}',
		);
		write(
			"qi-text-de",
			'{"1":{"name":"Titel","description":"Beschreibung","objectives":[]}}',
		);
		write(
			"building-text-de",
			'{"buildings":{"Barn":"Stall"},"animals":{},"descriptions":{}}',
		);
		expect(catalogDirectory(source, locales)).toBe(source);
	} finally {
		rmSync(source, { recursive: true, force: true });
	}
});

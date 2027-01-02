import { readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

import { languages } from "../src/lib/i18n/languages.ts";
import { localizedInputs } from "./resource-inputs.mts";

// Require the languages offered by the editor. Vite may emit additional lazy
// chunks for installed languages without exposing them in the language picker.
export function catalogDirectory(
	source: string,
	locales: readonly string[] = languages,
) {
	for (const [family, input] of localizedInputs) {
		// The first supported catalog defines the identities for this family.
		let reference: Set<string> | undefined;
		for (const locale of locales) {
			if (input.overlay === true && locale === "en") continue;
			const filename = `${family}-${locale}.json`;
			const path = join(source, filename);
			if (statSync(path, { throwIfNoEntry: false })?.isFile() !== true)
				throw new Error(
					`Missing required localized catalog: ${join(source, filename)}`,
				);
			// Dynamic imports cannot check external JSON. Reject empty placeholders
			// and blank translations before checking the identity set.
			const content = readFileSync(path, "utf8");
			const table: unknown = JSON.parse(content);
			if (
				typeof table !== "object" ||
				table === null ||
				Array.isArray(table) ||
				Object.keys(table).length === 0 ||
				!validEntries(family, table)
			)
				throw new Error(`Invalid localized catalog: ${path}`);
			// Translation overlays can omit unchanged text and source-only fields.
			if (input.overlay === true) continue;

			// Report both directions so a renamed key cannot pass a count check.
			const keys = new Set(Object.keys(table));
			const baseline = reference;
			if (baseline) {
				const missing = [...baseline].filter((key) => !keys.has(key));
				const extra = [...keys].filter((key) => !baseline.has(key));
				if (missing.length > 0 || extra.length > 0)
					throw new Error(
						`Catalog key mismatch in ${path}: missing ${JSON.stringify(missing)}, extra ${JSON.stringify(extra)}`,
					);
			} else reference = keys;
		}
	}
	return resolve(source);
}

// The dynamic import is untyped at runtime. Check the shapes used by the
// label projections before a malformed export can reach the editor.
function record(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}
function validEntries(family: string, table: object) {
	const text = (value: unknown) =>
		typeof value === "string" && value.trim() !== "";
	if (family === "building-text")
		return (
			record(table) &&
			["buildings", "animals", "descriptions"].every((key) => {
				const group = table[key];
				return record(group) && Object.values(group).every(text);
			})
		);
	return Object.values(table).every((entry: unknown) => {
		switch (family) {
			case "achievement-text":
				return (
					record(entry) && text(entry["name"]) && text(entry["description"])
				);
			case "quest-text":
				return (
					record(entry) &&
					text(entry["title"]) &&
					typeof entry["description"] === "string" &&
					Object.values(entry).every((value) => typeof value === "string")
				);
			case "qi-text":
				return (
					record(entry) &&
					text(entry["name"]) &&
					typeof entry["description"] === "string" &&
					Array.isArray(entry["objectives"]) &&
					entry["objectives"].every((v: unknown) => typeof v === "string")
				);
			default:
				return text(entry);
		}
	});
}

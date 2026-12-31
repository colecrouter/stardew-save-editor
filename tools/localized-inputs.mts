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
	for (const family of localizedInputs.keys()) {
		// The first supported catalog defines the identities for this family.
		let reference: Set<string> | undefined;
		for (const locale of locales) {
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
				Object.values(table).some(
					(value: unknown) => typeof value !== "string" || value.trim() === "",
				)
			)
				throw new Error(`Invalid localized item catalog: ${path}`);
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

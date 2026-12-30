import { fromStore } from "svelte/store";
import toRuntime, { type CatalogModule } from "wuchale/runtime";

import { activeLanguage } from "../active-language.ts";
import type { EditorLocale } from "../languages.ts";

const locale = fromStore(activeLanguage);

export function featureRuntime(
	loadCatalog: (id: number, language: EditorLocale) => Promise<CatalogModule>,
) {
	// Each adapter owns one catalog per language (load ID zero). Keep successes
	// across switches and allow a failed import to be retried.
	const prepared = new Map<EditorLocale, ReturnType<typeof toRuntime>>();
	async function prepare(language: EditorLocale) {
		if (prepared.has(language)) return;
		const catalog = await loadCatalog(0, language);
		prepared.set(language, toRuntime(catalog, language));
	}

	// Wuchale reads this inside derived expressions. Preparing a language has
	// no visible effect until the coordinator publishes the new selection.
	function getRuntime() {
		const runtime = prepared.get(locale.current);
		if (!runtime) throw new Error(`Missing ${locale.current} catalog`);
		return runtime;
	}
	return { prepare, getRuntime, getRuntimeRx: getRuntime };
}

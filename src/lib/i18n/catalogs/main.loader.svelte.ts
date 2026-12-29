import { fromStore } from "svelte/store";
import toRuntime, { type CatalogModule } from "wuchale/runtime";

import { activeLanguage } from "../active-language.ts";
import type { EditorLocale } from "../languages.ts";

const locale = fromStore(activeLanguage);

// Wuchale supplies the compiled catalogs and tracks this reactive lookup.
export function getRuntime(catalogs: Record<EditorLocale, CatalogModule>) {
	return toRuntime(catalogs[locale.current], locale.current);
}

export const getRuntimeRx = getRuntime;

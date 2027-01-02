import type { EditorLocale } from "$lib/i18n/languages.ts";
import { LocalizedResource } from "$lib/shared/localized-resource.svelte.ts";

import { makeBuildingLabels } from "./i18n/building-labels.svelte.ts";

type Names = Readonly<Record<string, string>>;
export interface BuildingText {
	readonly buildings: Names;
	readonly descriptions: Names;
	readonly animals: Names;
}
export class BuildingLabels {
	readonly #resource;

	constructor(language: { readonly current: EditorLocale }) {
		// Saved types and source descriptions remain usable if the overlay is unavailable.
		// Keep label helpers statically imported so only the JSON overlay is lazy.
		this.#resource = new LocalizedResource(
			language,
			(locale) =>
				locale === "en"
					? Promise.resolve(makeBuildingLabels(undefined))
					: import(`$catalogs/building-text-${locale}.json`).then(
							(catalog: { default: BuildingText }) =>
								makeBuildingLabels(catalog.default),
						),
		);
	}

	get promise() {
		return this.#resource.promise;
	}
}

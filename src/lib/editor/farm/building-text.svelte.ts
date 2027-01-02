import type { EditorLocale } from "$lib/i18n/languages.ts";

type Names = Readonly<Record<string, string>>;
export interface BuildingText {
	readonly buildings: Names;
	readonly descriptions: Names;
	readonly animals: Names;
}
export class BuildingLabels {
	constructor(private readonly language: { readonly current: EditorLocale }) {}
	readonly promise = $derived.by(() => {
		// Saved types and source descriptions remain usable if the overlay is unavailable.
		const locale = this.language.current;
		const text =
			locale === "en"
				? Promise.resolve(undefined)
				: import(`$catalogs/building-text-${locale}.json`)
						.then((catalog: { default: BuildingText }) => catalog.default)
						.catch(() => undefined);
		return Promise.all([import("./i18n/building-labels.svelte.ts"), text]).then(
			([{ makeBuildingLabels }, catalog]) => makeBuildingLabels(catalog),
		);
	});
}

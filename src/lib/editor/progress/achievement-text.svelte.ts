import type { EditorLocale } from "$lib/i18n/languages.ts";
import { LocalizedResource } from "$lib/shared/localized-resource.svelte.ts";

type Achievements = Readonly<
	Record<string, { readonly name: string; readonly description: string }>
>;
export class AchievementText {
	readonly #resource;

	constructor(language: { readonly current: EditorLocale }) {
		// The diagnostic model already retains the source name and description.
		this.#resource = new LocalizedResource<Achievements>(
			language,
			(locale) =>
				locale === "en"
					? Promise.resolve<Achievements>({})
					: import(`$catalogs/achievement-text-${locale}.json`).then(
							(catalog: { default: Achievements }) => catalog.default,
						),
		);
	}

	get promise() {
		return this.#resource.promise;
	}
}

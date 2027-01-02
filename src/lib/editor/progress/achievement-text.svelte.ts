import type { EditorLocale } from "$lib/i18n/languages.ts";

type Achievements = Readonly<
	Record<string, { readonly name: string; readonly description: string }>
>;
export class AchievementText {
	constructor(private readonly language: { readonly current: EditorLocale }) {}
	// The diagnostic model already retains the source name and description.
	readonly promise = $derived.by(() => {
		const locale = this.language.current;
		if (locale === "en") return Promise.resolve<Achievements>({});
		return import(`$catalogs/achievement-text-${locale}.json`)
			.then((catalog: { default: Achievements }) => catalog.default)
			.catch((): Achievements => ({}));
	});
}

import type { EditorLocale } from "$lib/i18n/languages.ts";

import type { QuestDefinitions } from "./story-quests.ts";
// Display-only exports omit gameplay fields used to create saved quests.
export type QiText = Readonly<
	Record<
		string,
		{
			readonly name: string;
			readonly description: string;
			readonly objectives: readonly string[];
		}
	>
>;
export type QuestText = Readonly<
	Record<
		string,
		{
			readonly title: string;
			readonly description: string;
			readonly objective?: string;
			readonly rewardDescription?: string;
		}
	>
>;
export class QiOrders {
	constructor(private readonly language: { readonly current: EditorLocale }) {}
	// The order definitions supply the original objectives.
	readonly promise = $derived.by(() => {
		const locale = this.language.current;
		if (locale === "en") return Promise.resolve<QiText>({});
		return import(`$catalogs/qi-text-${locale}.json`)
			.then((catalog: { default: QiText }) => catalog.default)
			.catch((): QiText => ({}));
	});
}
export class QuestLabels {
	constructor(private readonly language: { readonly current: EditorLocale }) {}
	readonly promise = $derived.by(() => {
		// Match vanilla fields before translating. English can use saved text directly.
		const locale = this.language.current;
		const translated =
			locale === "en"
				? Promise.resolve<QuestText>({})
				: import(`$catalogs/quest-text-${locale}.json`)
						.then((catalog: { default: QuestText }) => catalog.default)
						.catch((): QuestText => ({}));
		const sources =
			locale === "en"
				? Promise.resolve<QuestDefinitions>(new Map())
				: import("./story-quests.ts")
						.then(({ storyQuestsResource }) => storyQuestsResource.promise)
						.catch((): QuestDefinitions => new Map());
		return Promise.all([
			import("./i18n/quest-labels.svelte.ts"),
			sources,
			translated,
		]).then(([{ makeQuestLabels }, definitions, text]) =>
			makeQuestLabels(definitions, text),
		);
	});
}

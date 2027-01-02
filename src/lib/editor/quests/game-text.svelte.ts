import type { EditorLocale } from "$lib/i18n/languages.ts";
import { LocalizedResource } from "$lib/shared/localized-resource.svelte.ts";

import { makeQuestLabels } from "./i18n/quest-labels.svelte.ts";
import { type QuestDefinitions, storyQuestsResource } from "./story-quests.ts";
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
	readonly #resource;

	constructor(language: { readonly current: EditorLocale }) {
		// The order definitions supply the original objectives.
		this.#resource = new LocalizedResource<QiText>(
			language,
			(locale) =>
				locale === "en"
					? Promise.resolve<QiText>({})
					: import(`$catalogs/qi-text-${locale}.json`).then(
							(catalog: { default: QiText }) => catalog.default,
						),
		);
	}

	get promise() {
		return this.#resource.promise;
	}
}
export class QuestLabels {
	readonly #resource;

	constructor(language: { readonly current: EditorLocale }) {
		// Match vanilla fields before translating. English can use saved text directly.
		// Keep label helpers statically imported so only optional JSON downloads can fail.
		this.#resource = new LocalizedResource(
			language,
			(locale) =>
				locale === "en"
					? Promise.resolve(makeQuestLabels(new Map(), {}))
					: Promise.all([
							storyQuestsResource.promise,
							import(`$catalogs/quest-text-${locale}.json`),
						]).then(
							([definitions, catalog]: [
								QuestDefinitions,
								{ default: QuestText },
							]) => makeQuestLabels(definitions, catalog.default),
						),
		);
	}

	get promise() {
		return this.#resource.promise;
	}
}

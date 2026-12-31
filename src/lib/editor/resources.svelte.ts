import { createContext } from "svelte";

import { activeLanguage } from "$lib/i18n/language.svelte.ts";
import type { EditorLocale } from "$lib/i18n/languages.ts";

import { ItemDescriptions } from "./inventory/item-descriptions.svelte.ts";
import { ItemNames } from "./inventory/item-names.svelte.ts";
import { giftNames, materials, recipeNames } from "./inventory/name-indexes.ts";
import { locationNames } from "./locations/location-names.ts";
import { achievementText } from "./progress/achievement-text.ts";
import { qiText } from "./quests/game-text.ts";
import { villagerDescriptions } from "./relationships/villager-descriptions.ts";

// The layout owns one reactive selection. Each derived promise starts on
// first read and stays shared until the language changes. The underlying
// imports remain cached independently of the lifetime of this editor.
export class Resources {
	readonly #selection;
	readonly #names;
	readonly #descriptions;
	constructor(language: { readonly current: EditorLocale }) {
		this.#selection = language;
		// Share one reactive owner per context without starting either download.
		this.#names = new ItemNames(language);
		this.#descriptions = new ItemDescriptions(language);
	}
	get language() {
		return this.#selection.current;
	}
	get itemNames() {
		return this.#names.promise;
	}
	readonly locationNames = $derived(locationNames.forLanguage(this.language));
	get itemDescriptions() {
		return this.#descriptions.promise;
	}
	readonly achievementText = $derived(
		achievementText.forLanguage(this.language),
	);
	readonly villagerDescriptions = $derived(
		villagerDescriptions.forLanguage(this.language),
	);
	readonly qiText = $derived(qiText.forLanguage(this.language));
	// Build each search index once per active catalog, only on demand.
	readonly giftNames = $derived(this.itemNames.then(giftNames));
	readonly materials = $derived(this.itemNames.then(materials));
	readonly recipeNames = $derived(
		this.load((language) =>
			this.itemNames.then((items) => recipeNames(language, items)),
		),
	);
	// Feature modules include presentation code and game data. Import them
	// only when a consumer reads the corresponding catalog. Capture language
	// before the asynchronous import so a later switch invalidates the request.
	private load<T>(select: (language: EditorLocale) => Promise<T>) {
		return select(this.language);
	}
	readonly eventCopy = $derived(
		this.load((language) =>
			import("./events/event-text.ts").then(({ eventCopy }) =>
				eventCopy.forLanguage(language),
			),
		),
	);

	readonly bundleNames = $derived(
		this.load((language) =>
			import("./community/i18n/labels.svelte.ts").then(({ bundleNames }) =>
				bundleNames.forLanguage(language),
			),
		),
	);
	readonly questLabels = $derived(
		this.load((language) =>
			import("./quests/i18n/quest-labels.svelte.ts").then(({ questLabels }) =>
				questLabels.forLanguage(language),
			),
		),
	);
	readonly buildingLabels = $derived(
		this.load((language) =>
			import("./farm/i18n/building-labels.svelte.ts").then(
				({ buildingLabels }) => buildingLabels.forLanguage(language),
			),
		),
	);
	// Resolve both parts of a chest label from the same language snapshot.
	readonly inventoryNames = $derived(
		Promise.all([this.itemNames, this.locationNames]).then(
			([items, places]) => ({ items, places }),
		),
	);
}

const [resources, setResources, hasResources] = createContext<Resources>();

export function provideResources(language: { readonly current: EditorLocale }) {
	return setResources(new Resources(language));
}

export function getResources() {
	// Standalone panels mount without the Kit layout. Establish their boundary
	// once so descendants also inherit the panel's resources.
	return hasResources() ? resources() : provideResources(activeLanguage);
}

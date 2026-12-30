import { createContext } from "svelte";
import { fromStore, type Readable } from "svelte/store";

import { activeLanguage } from "$lib/i18n/active-language.ts";
import type { EditorLocale } from "$lib/i18n/languages.ts";

import { itemDescriptionsResource } from "./inventory/item-descriptions.ts";
import { itemNames } from "./inventory/item-names.ts";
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
	constructor(language: Readable<EditorLocale>) {
		this.#selection = fromStore(language);
	}
	get language() {
		return this.#selection.current;
	}
	readonly itemNames = $derived(itemNames.forLanguage(this.language));
	readonly locationNames = $derived(locationNames.forLanguage(this.language));
	readonly itemDescriptions = $derived(
		itemDescriptionsResource.forLanguage(this.language),
	);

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

export function provideResources(language: Readable<EditorLocale>) {
	return setResources(new Resources(language));
}

export function getResources() {
	// Standalone panels mount without the Kit layout. Establish their boundary
	// once so descendants also inherit the panel's resources.
	return hasResources() ? resources() : provideResources(activeLanguage);
}

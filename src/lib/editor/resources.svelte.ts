import { createContext } from "svelte";

import { activeLanguage } from "$lib/i18n/language.svelte.ts";
import type { EditorLocale } from "$lib/i18n/languages.ts";
import { RetrySignal } from "$lib/shared/localized-resource.svelte.ts";

import { BundleNames } from "./community/bundle-names.svelte.ts";
import { EventCopyResource } from "./events/event-copy.svelte.ts";
import { BuildingLabels } from "./farm/building-text.svelte.ts";
import { ItemDescriptions } from "./inventory/item-descriptions.svelte.ts";
import { ItemNames } from "./inventory/item-names.svelte.ts";
import { giftNames, materials, recipeNames } from "./inventory/name-indexes.ts";
import { LocationNames } from "./locations/location-names.svelte.ts";
import { AchievementText } from "./progress/achievement-text.svelte.ts";
import { QiOrders, QuestLabels } from "./quests/game-text.svelte.ts";
import { VillagerDescriptions } from "./relationships/villager-descriptions.svelte.ts";
// The layout owns one reactive selection. Each derived promise starts on
// first read and stays shared until the language changes. The underlying
// imports remain cached independently of the lifetime of this editor.
export class Resources {
	readonly #selection;
	readonly #panelAttempt = new RetrySignal();
	readonly #itemNames;
	readonly #itemDescriptions;
	readonly #locationNames;
	readonly #achievementText;
	readonly #bundleNames;
	readonly #villagerDescriptions;
	readonly #qiText;
	readonly #questLabels;
	readonly #buildingLabels;
	readonly #eventCopy;
	constructor(language: { readonly current: EditorLocale }) {
		const attempt = this.#panelAttempt;
		// Panel recovery invalidates the lazy imports without starting unused loads.
		const selection = {
			get current() {
				// oxlint-disable-next-line typescript/no-meaningless-void-operator -- Track each panel retry alongside the selected locale.
				void attempt.version;
				return language.current;
			},
		};
		this.#selection = selection;
		this.#itemNames = new ItemNames(selection);
		this.#itemDescriptions = new ItemDescriptions(selection);
		this.#locationNames = new LocationNames(selection);
		this.#achievementText = new AchievementText(selection);
		this.#bundleNames = new BundleNames(selection);
		this.#villagerDescriptions = new VillagerDescriptions(selection);
		this.#qiText = new QiOrders(selection);
		this.#questLabels = new QuestLabels(selection);
		this.#buildingLabels = new BuildingLabels(selection);
		this.#eventCopy = new EventCopyResource(selection, this.#locationNames);
	}
	get itemNames() {
		return this.#itemNames.promise;
	}
	get itemDescriptions() {
		return this.#itemDescriptions.promise;
	}
	get locationNames() {
		return this.#locationNames.promise;
	}
	get removalList() {
		return this.#locationNames.removalList;
	}
	get achievementText() {
		return this.#achievementText.promise;
	}
	get bundleNames() {
		return this.#bundleNames.promise;
	}
	get villagerDescriptions() {
		return this.#villagerDescriptions.promise;
	}
	get qiText() {
		return this.#qiText.promise;
	}
	get questLabels() {
		return this.#questLabels.promise;
	}
	get buildingLabels() {
		return this.#buildingLabels.promise;
	}
	get eventCopy() {
		return this.#eventCopy.promise;
	}
	retryPanel() {
		this.#panelAttempt.retry();
	}
	retryEventCopy() {
		this.#locationNames.retry();
		this.#eventCopy.retry();
	}
	// Build each search index once per active catalog, only on demand.
	readonly giftNames = $derived(this.itemNames.then(giftNames));
	readonly materials = $derived(this.itemNames.then(materials));
	readonly recipeNames = $derived.by(() => {
		const locale = this.#selection.current;
		return this.itemNames.then((items) => recipeNames(locale, items));
	});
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

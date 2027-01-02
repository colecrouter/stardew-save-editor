import {
	appearanceRow,
	appearanceTitle,
} from "../appearance/i18n/history.svelte.ts";
import { calendarTitle } from "../calendar/i18n/calendar.svelte.ts";
import { calendarRow } from "../calendar/i18n/history.svelte.ts";
import {
	characterRow,
	characterTitle,
} from "../character/i18n/history.svelte.ts";
import {
	communityRow,
	communityTitle,
} from "../community/i18n/history.svelte.ts";
import { eventRow, eventTitle } from "../events/i18n/history.svelte.ts";
import { childrenRow } from "../family/i18n/children-history.svelte.ts";
import { pregnancyRow } from "../family/i18n/pregnancy-history.svelte.ts";
import {
	buildingRow,
	buildingTitle,
} from "../farm/i18n/building-history.svelte.ts";
import { farmRow, farmTitle } from "../farm/i18n/history.svelte.ts";
import { farmerRow, farmerTitle } from "../farmers/i18n/history.svelte.ts";
import { inventoryRow } from "../inventory/i18n/history.svelte.ts";
import { inventoryTitle } from "../inventory/i18n/index.ts";
import { mapRow, mapTitle } from "../locations/i18n/map-comparison.svelte.ts";
import { petRow, petTitle } from "../pets/i18n/history.svelte.ts";
import {
	progressRow,
	progressTitle,
} from "../progress/i18n/progress-history.svelte.ts";
import {
	recipeRow,
	recipeTitle,
} from "../progress/i18n/recipe-history.svelte.ts";
import { qiRow, qiTitle } from "../quests/i18n/qi-history.svelte.ts";
import { questRow, questTitle } from "../quests/i18n/quest-history.svelte.ts";
import type { QiOrderTemplates } from "../quests/qi-order-templates.ts";
import {
	relationshipsRow,
	relationshipsTitle,
} from "../relationships/i18n/history.svelte.ts";
import type { Resources } from "../resources.svelte.ts";
import type { ReviewChange, ReviewFeature } from "./review-contract.ts";
import { presentReviewChange } from "./review-presentation.ts";

// Resolve captions at render time, including after a language switch that
// leaves the cached comparison and its revision untouched.
const titles: Partial<Record<ReviewFeature, () => string>> = {
	appearance: appearanceTitle,
	character: characterTitle,
	farm: farmTitle,
	recipes: recipeTitle,
	community: communityTitle,
	progress: progressTitle,
	relationships: relationshipsTitle,
	buildings: buildingTitle,
	locations: mapTitle,
	quests: questTitle,
	qi: qiTitle,
	calendar: calendarTitle,
	inventory: inventoryTitle,
	events: eventTitle,
	farmhands: farmerTitle,
	pets: petTitle,
};
export function comparisonTitle(feature: ReviewFeature, fallback: string) {
	return titles[feature]?.() ?? fallback;
}

// Start related reads together so a row always uses one language snapshot.
export class ComparisonLabels {
	constructor(private readonly resources: Resources) {}
	// Dispatch on captured facts, never the English labels used by the report.
	// Unconverted features retain their existing presentation.
	async row(change: ReviewChange, templates?: QiOrderTemplates) {
		if ("item" in change)
			return inventoryRow(change, await this.resources.inventoryNames);
		if (change.appearance !== undefined) return appearanceRow(change);
		if (change.recipe)
			return recipeRow(await this.resources.recipeNames, change);
		if (change.community) {
			const [bundleNames, itemNames] = await Promise.all([
				this.resources.bundleNames,
				this.resources.itemNames,
			]);
			return communityRow(change, bundleNames, itemNames);
		}
		if (change.quest) return questRow(change, await this.resources.questLabels);
		if (change.qi) return qiRow(change, await this.resources.qiText, templates);
		if (change.building) {
			const [buildingLabels, locationNames] = await Promise.all([
				this.resources.buildingLabels,
				this.resources.locationNames,
			]);
			return buildingRow(change, buildingLabels, locationNames);
		}
		if (change.children)
			return childrenRow(change, await this.resources.inventoryNames);
		if (change.pregnancy) return pregnancyRow(change.pregnancy);
		if (change.relationships) return relationshipsRow(change);
		if (change.progress)
			return progressRow(change, await this.resources.itemNames);
		if (change.pet) return petRow(change);
		if (change._tag === "FieldChanged") {
			if (change.map) {
				const [itemNames, buildingLabels] = await Promise.all([
					this.resources.itemNames,
					this.resources.buildingLabels,
				]);
				return mapRow(change.map, itemNames, buildingLabels.buildingName);
			}
			if (change.character) return characterRow(change);
			if (change.farmField !== undefined) return farmRow(change);
			if (change.calendar) return calendarRow(change.calendar);
			if (change.farmerField !== undefined)
				return farmerRow(change, await this.resources.locationNames);
		} else {
			if (change.eventId !== undefined)
				// Keep the row readable when event titles could not be downloaded.
				// Its label falls back to the event ID with a translated status.
				return eventRow(
					change,
					await this.resources.eventCopy.catch(() => undefined),
				);
			if (change.farmerHost !== undefined)
				return farmerRow(change, await this.resources.locationNames);
		}
		return presentReviewChange(change, templates);
	}
}

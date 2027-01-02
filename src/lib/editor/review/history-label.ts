import { createContext } from "svelte";

import { appearanceHistory } from "../appearance/i18n/history.svelte.ts";
import { calendarHistory } from "../calendar/i18n/history.svelte.ts";
import { characterHistory } from "../character/i18n/history.svelte.ts";
import { communityHistory } from "../community/i18n/history.svelte.ts";
import { eventHistory } from "../events/i18n/history.svelte.ts";
import { childrenHistory } from "../family/i18n/children-history.svelte.ts";
import { pregnancyHistory } from "../family/i18n/pregnancy-history.svelte.ts";
import { buildingHistory } from "../farm/i18n/building-history.svelte.ts";
import { farmHistory } from "../farm/i18n/history.svelte.ts";
import { farmerHistory } from "../farmers/i18n/history.svelte.ts";
import { inventoryHistory } from "../inventory/i18n/history.svelte.ts";
import { mapHistory } from "../locations/i18n/map-history.svelte.ts";
import { petHistory } from "../pets/i18n/history.svelte.ts";
import { progressHistory } from "../progress/i18n/progress-history.svelte.ts";
import { recipeHistory } from "../progress/i18n/recipe-history.svelte.ts";
import { qiHistory } from "../quests/i18n/qi-history.svelte.ts";
import { questHistory } from "../quests/i18n/quest-history.svelte.ts";
import { relationshipsHistory } from "../relationships/i18n/history.svelte.ts";
import type { Resources } from "../resources.svelte.ts";
import { nonemptyText } from "../session/plain-data.ts";
import {
	headingOperations,
	type ReviewMetadata,
} from "../session/transaction-annotations.ts";

// Capture the resource owner while the component has context. Receipts can
// arrive much later, so select catalogs when formatting each operation.
export class HistoryLabels {
	constructor(private readonly resources: Resources) {}
	// Preserve feature-owned labels until those operations supply display facts.
	async operationLabel(operation: ReviewMetadata) {
		const detail = operation.description;
		if (!detail) return operation.label;
		if (detail.kind === "building-edit")
			return buildingHistory(detail, await this.resources.buildingLabels);
		if (detail.kind === "map-edit") {
			const [materials, buildings] = await Promise.all([
				this.resources.materials,
				this.resources.buildingLabels,
			]);
			return mapHistory(materials, detail, buildings);
		}
		if (detail.kind === "quest-edit")
			return questHistory(detail, await this.resources.questLabels);
		if (detail.kind === "qi-edit")
			return qiHistory(detail, await this.resources.qiText);
		if (detail.kind === "relationships-edit")
			return relationshipsHistory(detail);
		if (detail.kind === "pregnancy-edit") return pregnancyHistory(detail);
		if (detail.kind === "children-edit") return childrenHistory(detail);
		if (detail.kind === "progress-edit")
			return progressHistory(detail, await this.resources.itemNames);
		if (detail.kind === "community-edit")
			return communityHistory(detail, await this.resources.bundleNames);
		if (detail.kind === "recipe-edit")
			return recipeHistory(await this.resources.recipeNames, detail);
		if (detail.kind === "farm-edit") return farmHistory(detail);
		if (detail.kind === "character-edit") return characterHistory(detail);
		if (detail.kind === "appearance-edit") return appearanceHistory(detail);
		if (detail.kind === "event-edit")
			// The Events panel reports a failed download and offers a retry. Here the
			// edit must stay readable, so its label falls back to the event ID.
			return eventHistory(
				detail,
				await this.resources.eventCopy.catch(() => undefined),
			);
		if (detail.kind === "farmer-edit") return farmerHistory(detail);
		if (detail.kind === "pet-edit") return petHistory(detail);
		return detail.kind === "calendar-date" || detail.kind === "calendar-weather"
			? calendarHistory(detail)
			: inventoryHistory(detail, await this.resources.inventoryNames);
	}

	// Annotated transactions and slot receipts share a heading. Other actions
	// keep their original labels. Keep mixed operations in commit order.
	async historyLabel(entry: {
		label: string;
		annotations: readonly ReviewMetadata[];
	}) {
		const operations = headingOperations(entry.annotations);
		if (!operations.some((operation) => operation.description))
			return entry.label;
		// Resolve independent operations together while preserving commit order.
		const labels = await Promise.all(
			operations.map((operation) => this.operationLabel(operation)),
		);
		return labels
			.map((label) => nonemptyText(label) ?? "Unlabelled changes")
			.join("; ");
	}
}

export const [getHistoryLabels, setHistoryLabels] =
	createContext<HistoryLabels>();

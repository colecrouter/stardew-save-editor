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
import {
	inventoryHistory,
	type Names,
} from "../inventory/i18n/history.svelte.ts";
import { mapHistory } from "../locations/i18n/map-history.svelte.ts";
import { petHistory } from "../pets/i18n/history.svelte.ts";
import { progressHistory } from "../progress/i18n/progress-history.svelte.ts";
import { recipeHistory } from "../progress/i18n/recipe-history.svelte.ts";
import { qiHistory } from "../quests/i18n/qi-history.svelte.ts";
import { questHistory } from "../quests/i18n/quest-history.svelte.ts";
import { relationshipsHistory } from "../relationships/i18n/history.svelte.ts";
import { nonemptyText } from "../session/plain-data.ts";
import {
	headingOperations,
	type ReviewMetadata,
} from "../session/transaction-annotations.ts";

// Preserve feature-owned labels until those operations supply display facts.
export function operationLabel(operation: ReviewMetadata, names: Names) {
	const detail = operation.description;
	if (!detail) return operation.label;
	if (detail.kind === "building-edit") return buildingHistory(detail);
	if (detail.kind === "map-edit") return mapHistory(detail);
	if (detail.kind === "quest-edit") return questHistory(detail);
	if (detail.kind === "qi-edit") return qiHistory(detail);
	if (detail.kind === "relationships-edit") return relationshipsHistory(detail);
	if (detail.kind === "pregnancy-edit") return pregnancyHistory(detail);
	if (detail.kind === "children-edit") return childrenHistory(detail);
	if (detail.kind === "progress-edit") return progressHistory(detail);
	if (detail.kind === "community-edit") return communityHistory(detail);
	if (detail.kind === "recipe-edit") return recipeHistory(detail);
	if (detail.kind === "farm-edit") return farmHistory(detail);
	if (detail.kind === "character-edit") return characterHistory(detail);
	if (detail.kind === "appearance-edit") return appearanceHistory(detail);
	if (detail.kind === "event-edit") return eventHistory(detail);
	if (detail.kind === "farmer-edit") return farmerHistory(detail);
	if (detail.kind === "pet-edit") return petHistory(detail);
	return detail.kind === "calendar-date" || detail.kind === "calendar-weather"
		? calendarHistory(detail)
		: inventoryHistory(detail, names);
}

// Annotated transactions and slot receipts share a heading. Other actions
// keep their original labels. Keep mixed operations in commit order.
export function historyLabel(
	entry: {
		label: string;
		annotations: readonly ReviewMetadata[];
	},
	names: Names,
) {
	const operations = headingOperations(entry.annotations);
	if (!operations.some((operation) => operation.description))
		return entry.label;
	return operations
		.map(
			(operation) =>
				nonemptyText(operationLabel(operation, names)) ?? "Unlabelled changes",
		)
		.join("; ");
}

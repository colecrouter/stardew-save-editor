import { calendarTitle } from "../calendar/i18n/calendar.svelte.ts";
import { calendarRow } from "../calendar/i18n/history.svelte.ts";
import { eventRow, eventTitle } from "../events/i18n/history.svelte.ts";
import { farmerRow, farmerTitle } from "../farmers/i18n/history.svelte.ts";
import { inventoryRow, type Names } from "../inventory/i18n/history.svelte.ts";
import { inventoryTitle } from "../inventory/i18n/index.ts";
import { petRow, petTitle } from "../pets/i18n/history.svelte.ts";
import type { QiOrderTemplates } from "../quests/qi-order-templates.ts";
import type { ReviewChange, ReviewFeature } from "./review-contract.ts";
import { presentReviewChange } from "./review-presentation.ts";

// Resolve captions at render time, including after a language switch that
// leaves the cached comparison and its revision untouched.
const titles: Partial<Record<ReviewFeature, () => string>> = {
	calendar: calendarTitle,
	inventory: inventoryTitle,
	events: eventTitle,
	farmhands: farmerTitle,
	pets: petTitle,
};
export function comparisonTitle(feature: ReviewFeature, fallback: string) {
	return titles[feature]?.() ?? fallback;
}

// Dispatch on captured facts, never the English labels used by the report.
// Unconverted features retain their existing presentation.
export function comparisonRow(
	change: ReviewChange,
	names: Names,
	templates?: QiOrderTemplates,
) {
	if ("item" in change) return inventoryRow(change, names);
	if (change.pet) return petRow(change);
	if (change._tag === "FieldChanged") {
		if (change.calendar) return calendarRow(change.calendar);
		if (change.farmerField !== undefined) return farmerRow(change);
	} else {
		if (change.eventId !== undefined) return eventRow(change);
		if (change.farmerHost !== undefined) return farmerRow(change);
	}
	return presentReviewChange(change, templates);
}

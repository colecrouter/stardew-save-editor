import type { CalendarComparison } from "../../review/review-contract.ts";
import type { CalendarReview } from "../calendar-review.ts";
import { formatDate, weatherName } from "./calendar.svelte.ts";

const labels = $derived({
	fields: { date: "Date", today: "Today", tomorrow: "Tomorrow" },
	farm: "Farm",
});

// The label describes the original operation, including when it is undone.
// Keep both day choices as complete sentences for translators.
export function calendarHistory(description: CalendarReview) {
	if (description.kind === "calendar-date")
		return `Set date to ${formatDate(description.date)}`;
	const weather = weatherName(description.value);
	return description.day === "today"
		? `Set today's weather to ${weather}`
		: `Set tomorrow's weather to ${weather}`;
}

// Show the imported and exported values even when several actions contributed.
export function calendarRow(change: CalendarComparison) {
	return {
		label: labels.fields[change.field],
		context: labels.farm,
		before:
			change.field === "date"
				? formatDate(change.before)
				: weatherName(change.before),
		after:
			change.field === "date"
				? formatDate(change.after)
				: weatherName(change.after),
	};
}

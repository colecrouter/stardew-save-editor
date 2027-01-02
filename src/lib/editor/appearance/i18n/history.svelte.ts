import type {
	EntityReviewChange,
	FieldReviewChange,
	ReviewValue,
} from "../../review/review-contract.ts";
import {
	presentReviewChange,
	type ReviewRow,
} from "../../review/review-presentation.ts";
import type { AppearanceReview } from "../appearance-review.ts";
import { appearanceCaption, appearanceLabels } from "./labels.svelte.ts";

const labels = $derived({
	title: /* @wc-context: Farmer appearance */ "Appearance",
	hair: "Hairstyle ID",
	absent: "Not present",
	unnamed: "Unnamed farmer",
});
export function appearanceTitle() {
	return labels.title;
}

function caption(field: AppearanceReview["field"]) {
	return field === "hair" ? labels.hair : appearanceCaption(field);
}

// Only the gender enum is translated. Player names and favorite things
// may literally be "Male" or "Female", and custom IDs must remain visible.
function valueLabel(field: AppearanceReview["field"], value: ReviewValue) {
	if (field === "gender") {
		if (value === /* @wc-ignore */ "Male") return appearanceLabels().male;
		if (value === /* @wc-ignore */ "Female") return appearanceLabels().female;
	}
	return value === null ? "—" : String(value);
}
export function appearanceHistory({ name, field, value }: AppearanceReview) {
	const farmer = name ?? labels.unnamed;
	return /* @wc-include */ `${farmer} · ${caption(field)}: ${valueLabel(field, value)}`;
}
export function appearanceRow(
	change: FieldReviewChange | EntityReviewChange,
): ReviewRow {
	const context = change.subject;
	if (change._tag !== /* @wc-ignore */ "FieldChanged") {
		const added = change._tag === /* @wc-ignore */ "EntityAdded";
		return {
			context,
			label: labels.title,
			before: added ? labels.absent : context,
			after: added ? context : labels.absent,
		};
	}
	if (change.appearance === undefined) return presentReviewChange(change);
	return {
		context,
		label: caption(change.appearance),
		before: valueLabel(change.appearance, change.before),
		after: valueLabel(change.appearance, change.after),
	};
}

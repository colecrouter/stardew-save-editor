import { fromStore } from "svelte/store";

import { activeLanguage } from "../../../i18n/active-language.ts";
import type {
	EntityReviewChange,
	FieldReviewChange,
	ReviewValue,
} from "../../review/review-contract.ts";
import {
	presentReviewChange,
	type ReviewRow,
} from "../../review/review-presentation.ts";
import type { CharacterReview } from "../character-review.ts";
import { fieldLabel, professionLabel } from "./labels.svelte.ts";

const language = fromStore(activeLanguage);
const labels = $derived({
	title: "Character",
	yes: "Yes",
	no: "No",
	none: /* @wc-context: No professions */ "None",
});
export function characterTitle() {
	return labels.title;
}

// Format numbers for the selected language without changing stored values.
function display(value: ReviewValue) {
	if (value === null) return "—";
	if (typeof value === "boolean") return value ? labels.yes : labels.no;
	return typeof value === "number"
		? value.toLocaleString(language.current)
		: value;
}
export function characterHistory({ field, value, farmer }: CharacterReview) {
	if (field === "house-cancel") return fieldLabel(field);
	if (field === "backpack") return `Resize backpack to ${value} slots`;
	// Profession keys include the numeric choice. Wallet flags use their field ID.
	const caption = field.startsWith("profession:")
		? professionLabel(Number(field.slice(11)))
		: fieldLabel(field);
	if (typeof value === "boolean")
		return value
			? `Enable ${caption}`
			: /* @wc-context: Remove profession or wallet unlock */ `Remove ${caption}`;
	const amount = display(value);
	return farmer === undefined
		? /* @wc-include */ `${caption}: ${amount}`
		: /* @wc-include */ `${farmer} · ${caption}: ${amount}`;
}

export function characterRow(
	change: FieldReviewChange | EntityReviewChange,
): ReviewRow {
	if (change._tag !== /* @wc-ignore */ "FieldChanged" || !change.character)
		return presentReviewChange(change);
	const detail = change.character;
	// Preserve modded IDs and original ordering on both sides of the comparison.
	const value = (raw: ReviewValue, ids: readonly number[] = []) => {
		if (detail.field !== "professions" || raw === null) return display(raw);
		return ids.length > 0 ? ids.map(professionLabel).join(", ") : labels.none;
	};
	return {
		label: fieldLabel(detail.field),
		context: change.subject,
		before: value(change.before, detail.before),
		after: value(change.after, detail.after),
	};
}

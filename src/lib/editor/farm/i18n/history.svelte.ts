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
import type { FarmReview } from "../farm-review.ts";
import { fieldCaption, rewardCaption } from "./labels.svelte.ts";

const language = fromStore(activeLanguage);
const labels = $derived({
	title: "Farm settings",
	farm: "Farm",
	monsters: "Monsters at night",
	on: "On",
	off: "Off",
});

export function farmTitle() {
	return labels.title;
}

// Keep the original display unit and enough precision for fractional margins.
function percent(value: number) {
	return value.toLocaleString(language.current, {
		maximumSignificantDigits: 15,
	});
}

// Each action is a complete phrase. A multi-field request is still one Undo step.
export function farmHistory({ change }: FarmReview) {
	const actions: string[] = [];
	if (change.name !== undefined) actions.push(`Rename farm to ${change.name}`);
	if (change.profitPercent !== undefined)
		actions.push(`Set profit margin to ${percent(change.profitPercent)}%`);
	if (change.monsters !== undefined)
		actions.push(
			change.monsters
				? "Enable monsters on the farm"
				: "Disable monsters on the farm",
		);
	if (change.mineRewards !== undefined)
		actions.push(`Set mine rewards to ${rewardCaption(change.mineRewards)}`);
	return actions.join("; ");
}

export function farmRow(
	change: FieldReviewChange | EntityReviewChange,
): ReviewRow {
	if (
		change._tag !== /* @wc-ignore */ "FieldChanged" ||
		change.farmField === undefined
	)
		return presentReviewChange(change);
	const field = change.farmField;
	// A farm name can match a known reward mode. Only translate identifiers
	// where the field defines their meaning.
	function valueLabel(value: ReviewValue) {
		if (value === null) return "—";
		if (typeof value === "boolean") return value ? labels.on : labels.off;
		if (typeof value === "number") return percent(value);
		return field === "mineRewards" ? rewardCaption(value) : value;
	}
	return {
		label: field === "monsters" ? labels.monsters : fieldCaption(field),
		context: labels.farm,
		before: valueLabel(change.before),
		after: valueLabel(change.after),
	};
}

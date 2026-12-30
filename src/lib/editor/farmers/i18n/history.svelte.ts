import { locationLabel } from "../../locations/i18n/labels.svelte.ts";
import type { Resources } from "../../resources.svelte.ts";
import type {
	EntityReviewChange,
	FieldReviewChange,
	ReviewValue,
} from "../../review/review-contract.ts";
import {
	presentReviewChange,
	type ReviewRow,
} from "../../review/review-presentation.ts";
import type { FarmerReview } from "../farmer-review.ts";

const labels = $derived({
	title: "Farmhands",
	role: "Farm role",
	home: "Home slot",
	host: "Host",
	farmhand: "Farmhand",
	absent: "Not present",
	reassign: "Reassign farmer slots",
});

export function farmerTitle() {
	return labels.title;
}

export function farmerHistory(_detail: FarmerReview) {
	return labels.reassign;
}

// A home is a location ID. Only known home names have translations, and
// the exact cabin identifier is useful when distinguishing multiple cabins.
function homeName(
	value: ReviewValue,
	places: Awaited<Resources["locationNames"]>,
) {
	return typeof value === "string" ? locationLabel(value, places) : "—";
}

function role(host: boolean) {
	return host ? labels.host : labels.farmhand;
}

export function farmerRow(
	change: EntityReviewChange | FieldReviewChange,
	places: Awaited<Resources["locationNames"]>,
): ReviewRow {
	const context = change.subject;
	if (change._tag === /* @wc-ignore */ "FieldChanged") {
		if (change.farmerRole)
			return {
				context,
				label: labels.role,
				before: role(change.farmerRole.before),
				after: role(change.farmerRole.after),
			};
		if (change.farmerField === /* @wc-ignore */ "Home")
			return {
				context,
				label: labels.home,
				before: homeName(change.before, places),
				after: homeName(change.after, places),
			};
	} else if (change.farmerHost !== undefined) {
		// A missing farmer has no role on that side of the comparison.
		const added = change._tag === /* @wc-ignore */ "EntityAdded";
		const value = role(change.farmerHost);
		return {
			context,
			label: labels.role,
			before: added ? labels.absent : value,
			after: added ? value : labels.absent,
		};
	}
	return presentReviewChange(change);
}

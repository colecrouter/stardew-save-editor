import type {
	EntityReviewChange,
	FieldReviewChange,
} from "../../review/review-contract.ts";
import {
	presentReviewChange,
	type ReviewRow,
} from "../../review/review-presentation.ts";
import type { RelationshipsReview } from "../relationships-review.ts";
import { villagerName } from "./relationships.svelte.ts";

const captions = $derived({
	title: "Relationships",
	points: "Friendship points",
	gifts: "Gifts this week",
	absent: "Not present",
});
export function relationshipsTitle() {
	return captions.title;
}

// Rebuild the original action independently of today's state of the friendship.
export function relationshipsHistory({ edit }: RelationshipsReview) {
	const name = villagerName(edit.name);
	switch (edit.kind) {
		case "add":
			return `Add ${name} relationship`;
		case "remove":
			return `Remove ${name} relationship`;
		case "points":
			return `Set friendship points with ${name} to ${edit.value}`;
		case "gifts":
			return `Set weekly gifts for ${name} to ${edit.value}`;
	}
}

export function relationshipsRow(
	change: FieldReviewChange | EntityReviewChange,
): ReviewRow {
	const row = change.relationships;
	if (!row) return presentReviewChange(change);
	const name = villagerName(row.name);
	// The subject identifies the farmer even if two players know the same villager.
	if (change._tag !== /* @wc-ignore */ "FieldChanged") {
		const added = change._tag === /* @wc-ignore */ "EntityAdded";
		return {
			label: `${name} relationship`,
			context: row.farmer,
			before: added ? captions.absent : name,
			after: added ? name : captions.absent,
		};
	}
	if (row.field === undefined) return presentReviewChange(change);
	const field =
		row.field === /* @wc-ignore */ "Friendship points"
			? captions.points
			: captions.gifts;
	return {
		label: /* @wc-include */ `${name} · ${field}`,
		context: row.farmer,
		before: String(change.before ?? "—"),
		after: String(change.after ?? "—"),
	};
}

import { fromStore } from "svelte/store";

import { itemNames } from "../../inventory/item-names.ts";
import type {
	EntityReviewChange,
	FieldReviewChange,
} from "../../review/review-contract.ts";
import {
	presentReviewChange,
	type ReviewRow,
} from "../../review/review-presentation.ts";
import { collectionName } from "../collection-presentation.ts";
import type { ProgressReview } from "../progress-review.ts";

const names = fromStore(itemNames.app);
const labels = $derived({ title: "Progress", absent: "Not recorded" });
export function progressTitle() {
	return labels.title;
}

export function progressHistory(edit: ProgressReview) {
	const name = collectionName(edit.id, edit.name, names.current);
	return edit.collection === "shipping"
		? `Update ${name} shipped count`
		: `Update ${name} catch count`;
}

export function progressRow(
	change: FieldReviewChange | EntityReviewChange,
): ReviewRow {
	if (!change.progress) return presentReviewChange(change);
	const { kind, id, name, farmer } = change.progress;
	const item = collectionName(id, name, names.current);
	// Membership and count are independent in imported saves.
	return {
		label:
			kind === "shipping" ? `${item} shipped count` : `${item} catch count`,
		context: farmer,
		before:
			change._tag === /* @wc-ignore */ "EntityAdded"
				? labels.absent
				: String(
						change._tag === /* @wc-ignore */ "FieldChanged"
							? change.before
							: change.progress.count,
					),
		after:
			change._tag === /* @wc-ignore */ "EntityRemoved"
				? labels.absent
				: String(
						change._tag === /* @wc-ignore */ "FieldChanged"
							? change.after
							: change.progress.count,
					),
	};
}

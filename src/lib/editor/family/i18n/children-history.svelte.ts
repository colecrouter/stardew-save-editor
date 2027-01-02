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
import type { ChildView } from "../children-data.ts";
import type { ChildrenReview } from "../children-review.ts";
import { childHome, childLabels, savedHat } from "./children.svelte.ts";

const labels = $derived({
	child: "Child",
	name: "Child name",
	absent: "Not present",
});

export function childrenHistory({ name, newName }: ChildrenReview) {
	return newName === undefined
		? `Edit child ${name}`
		: `Rename child ${name} to ${newName}`;
}

export function childrenRow(
	change: FieldReviewChange | EntityReviewChange,
	{ items, places }: Awaited<Resources["inventoryNames"]>,
): ReviewRow {
	const child = change.children;
	if (!child) return presentReviewChange(change);
	const context = childHome(child.home, places);
	if (change._tag !== /* @wc-ignore */ "FieldChanged") {
		const added = change._tag === /* @wc-ignore */ "EntityAdded";
		const name = child.name === "" ? labels.child : child.name;
		return {
			label: labels.child,
			context,
			before: added ? labels.absent : name,
			after: added ? name : labels.absent,
		};
	}
	// A field without a caption here keeps the English technical description.
	const { field } = child;
	if (field === undefined) return presentReviewChange(change);
	// Translate captions and known game values, preserving player text on both
	// sides. Only the name has wording specific to this comparison.
	const l = childLabels();
	function value(v: ReviewValue, hat: ChildView["hat"] | undefined) {
		if (v === null) return "—";
		if (field === "gender" && v === /* @wc-ignore */ "Male") return l.male;
		if (field === "gender" && v === /* @wc-ignore */ "Female") return l.female;
		if (field === "skin") return v === true ? l.dark : l.light;
		if (field === "stage") return l.stages[Number(v)] ?? String(v);
		if (field === "hat" && hat) return savedHat(hat, items);
		// Names, ages and unfamiliar saved values appear exactly as stored.
		return String(v);
	}
	return {
		label: field === "name" ? labels.name : l[field],
		context,
		before: value(change.before, child.previousHat),
		after: value(change.after, child.hat),
	};
}

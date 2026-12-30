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
	// Field keys belong to the technical comparison. Translate their captions
	// and only the known game values, preserving player text on both sides.
	const l = childLabels();
	const captions: Record<string, string> = {
		/* @wc-ignore */ "Child name": labels.name,
		Gender: l.gender,
		/* @wc-ignore */ "Dark skin": l.skin,
		/* @wc-ignore */ "Days old": l.days,
		/* @wc-ignore */ "Development stage": l.stage,
		Hat: l.hat,
	};
	const field = child.field ?? "";
	const caption = captions[field];
	if (caption === undefined || !Object.hasOwn(captions, field))
		return presentReviewChange(change);
	function value(v: ReviewValue, hat: ChildView["hat"] | undefined) {
		if (v === null) return "—";
		switch (field) {
			case /* @wc-ignore */ "Gender":
				if (v === /* @wc-ignore */ "Male") return l.male;
				if (v === /* @wc-ignore */ "Female") return l.female;
				break;
			case /* @wc-ignore */ "Dark skin":
				return v === true ? l.dark : l.light;
			case /* @wc-ignore */ "Development stage":
				return l.stages[Number(v)] ?? String(v);
			case /* @wc-ignore */ "Hat":
				if (hat) return savedHat(hat, items);
		}
		return String(v);
	}
	return {
		label: caption,
		context,
		before: value(change.before, child.previousHat),
		after: value(change.after, child.hat),
	};
}

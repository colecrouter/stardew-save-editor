import type {
	EntityReviewChange,
	FieldReviewChange,
} from "../../review/review-contract.ts";
import {
	presentReviewChange,
	type ReviewRow,
} from "../../review/review-presentation.ts";
import type { RecipeReview } from "../recipe-review.ts";
import { countLabel, recipeName } from "./recipe-labels.svelte.ts";

const labels = $derived({
	title: "Recipes",
	absent: "Not recorded",
	known: "Learned",
	unknown: "Not learned",
});
export function recipeTitle() {
	return labels.title;
}

// Resolve identity from the committed command so history follows the picker.
export function recipeHistory(
	recipes: ReadonlyMap<string, string>,
	{ change }: RecipeReview,
) {
	const name = recipeName(recipes, change.recipeKind, change.name);
	if (change.kind === "known")
		return change.value ? `Learn ${name}` : `Forget ${name}`;
	if (change.kind === "reset")
		return change.recipeKind === "cooking"
			? `Reset ${name} cooked count`
			: `Reset ${name} crafted count`;
	return change.recipeKind === "cooking"
		? `Update ${name} cooked count`
		: `Update ${name} crafted count`;
}

export function recipeRow(
	recipes: ReadonlyMap<string, string>,
	change: FieldReviewChange | EntityReviewChange,
): ReviewRow {
	if (!change.recipe) return presentReviewChange(change);
	const { kind, name, field } = change.recipe;
	const item = recipeName(recipes, kind, name);
	const context = change.subject;
	const label = countLabel(kind, item);
	// An explicit zero still counts as cooking the recipe. Only null is absent.
	if (change._tag === /* @wc-ignore */ "FieldChanged")
		return {
			label,
			context,
			before: change.before === null ? labels.absent : String(change.before),
			after: change.after === null ? labels.absent : String(change.after),
		};
	const added = change._tag === /* @wc-ignore */ "EntityAdded";
	// Imported crafting recipes may disappear completely when forgotten.
	if (field === "count")
		return {
			label,
			context,
			before: added ? labels.absent : String(change.value),
			after: added ? String(change.value) : labels.absent,
		};
	return {
		label:
			kind === "cooking" ? `${item} cooking recipe` : `${item} crafting recipe`,
		context,
		before: added ? labels.unknown : labels.known,
		after: added ? labels.known : labels.unknown,
	};
}

import type {
	EntityReviewChange,
	FieldReviewChange,
	ReviewValue,
} from "../../review/review-contract.ts";
import {
	presentReviewChange,
	type ReviewRow,
} from "../../review/review-presentation.ts";
import type { PetReview } from "../pet-review.ts";
import { appearanceCaption, petLabels, species } from "./pets.svelte.ts";

const labels = $derived({
	title: "Pets",
	pet: "Pet",
	type: /* @wc-context: Animal species */ "Species",
	breed: /* @wc-context: Pet breed */ "Breed",
	absent: "Not present",
});
export function petTitle() {
	return labels.title;
}

// Undo and Redo describe the original action. Keep the destination text
// separate from the original name so neither is ever a translation key.
export function petHistory({ name, edit }: PetReview) {
	const pet = name ?? petLabels().unnamed;
	switch (edit.kind) {
		case "name":
			return `Rename ${pet} to ${edit.value}`;
		case "friendship":
			return `Set friendship with ${pet} to ${edit.value}`;
		case "appearance":
			return `Change appearance of ${pet} to ${appearanceCaption(edit.value)}`;
	}
}

export function petRow(
	change: FieldReviewChange | EntityReviewChange,
): ReviewRow {
	const pet = change.pet;
	if (!pet) return presentReviewChange(change);
	const name = pet.name ?? petLabels().unnamed;
	if (change._tag !== /* @wc-ignore */ "FieldChanged") {
		const added = change._tag === /* @wc-ignore */ "EntityAdded";
		return {
			label: labels.pet,
			context: name,
			before: added ? labels.absent : name,
			after: added ? name : labels.absent,
		};
	}
	const field = pet.field;
	if (field === undefined) return presentReviewChange(change);
	const caption = {
		Name: petLabels().name,
		Friendship: petLabels().friendship,
		Type: labels.type,
		Breed: labels.breed,
	}[field];
	// Only species are catalog keys. Names and breed IDs such as "Cat"
	// or "007" must survive exactly as the player or mod supplied them.
	function valueLabel(value: ReviewValue) {
		if (value === null) return "—";
		return field === /* @wc-ignore */ "Type" && typeof value === "string"
			? species(value)
			: String(value);
	}
	return {
		label: /* @wc-include */ `${name} · ${caption}`,
		context: labels.pet,
		before: valueLabel(change.before),
		after: valueLabel(change.after),
	};
}

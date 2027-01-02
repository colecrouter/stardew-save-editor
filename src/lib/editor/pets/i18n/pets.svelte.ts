import { locationLabel } from "../../locations/i18n/labels.svelte.ts";
import { sessionFeedback } from "../../session/i18n/errors.svelte.ts";
import type { PetAppearanceData } from "../pet-appearance.ts";
import type { PetRestriction, PetView } from "../pet-data.ts";
import { PetInvalid } from "../pet-operations.ts";

const labels = $derived({
	name: /* @wc-context: Pet name */ "Name",
	friendship: /* @wc-context: Friendship with a pet */ "Friendship",
	appearance: /* @wc-context: Pet type and breed */ "Appearance",
	unnamed: "Unnamed pet",
	unknownType: "Unknown pet type",
	unknownBreed: /* @wc-context: Missing pet breed */ "Unknown",
	unknownLocation: "Unknown location",
	unreadable: "Unreadable saved appearance",
	missingAppearance: "The saved appearance is unreadable.",
	missingName: "The saved name is unsupported.",
	missingFriendship: "The saved friendship is unsupported.",
	restrictions: {
		unreadable: "A saved location or character collection is unreadable.",
		identity: "This pet has a missing or duplicated saved identity.",
		unsupported: "This pet class is read-only.",
	} satisfies Record<PetRestriction, string>,
	failures: {
		invalid: "Choose a valid pet field value.",
		emptyName: "The pet needs a name.",
		identity: "This pet no longer has an unambiguous supported saved record.",
		load: "Pet appearance data could not be loaded.",
		unsupported: "Choose a supported pet appearance.",
		appearance: "This saved pet appearance is unreadable.",
		missingName: "This saved pet name is missing.",
		friendship: "This saved pet friendship is unsupported.",
	} satisfies Record<PetInvalid["problem"], string>,
});

export function petLabels() {
	return labels;
}

// Missing names have an editor placeholder. A real name is always player text.
export function petName(pet: PetView) {
	return pet.nameEditable ? pet.name : labels.unnamed;
}

export function petRestriction(reason: PetRestriction | undefined) {
	return reason === undefined ? undefined : labels.restrictions[reason];
}

// Only pet rejections have these codes. The session describes its own
// rejections, and unrelated command errors keep their diagnostic.
export function petFeedback(failure: { readonly message: string }) {
	return failure instanceof PetInvalid
		? labels.failures[failure.problem]
		: sessionFeedback(failure);
}

// Translate known game IDs only at display time. Modded species, breed IDs
// and locations stay verbatim, including in the custom appearance option.
export function species(type: string | undefined) {
	if (type === undefined) return labels.unknownType;
	switch (type) {
		case /* @wc-ignore */ "Cat":
			return "Cat";
		case /* @wc-ignore */ "Dog":
			return "Dog";
		case /* @wc-ignore */ "Turtle":
			return "Turtle";
		default:
			return type;
	}
}

export function petSummary(
	pet: PetView,
	places: Readonly<Record<string, string>>,
) {
	const location =
		pet.location === undefined
			? labels.unknownLocation
			: locationLabel(pet.location, places);
	return `${species(pet.type)} · Breed ${pet.breed ?? labels.unknownBreed} · ${location}`;
}

export function appearanceCaption(
	appearance: Pick<PetAppearanceData, "petType" | "breedId">,
) {
	return `${species(appearance.petType)} — breed ${appearance.breedId}`;
}

export function customAppearance(pet: PetView) {
	return `Custom (${species(pet.type)} — breed ${pet.breed ?? labels.unknownBreed})`;
}

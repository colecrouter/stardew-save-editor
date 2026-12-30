import { fromStore } from "svelte/store";

import { FieldValidationError } from "../../fields/field.ts";
import { displayItemName, itemNames } from "../../inventory/item-names.ts";
import { locationLabel } from "../../locations/i18n/labels.svelte.ts";
import { locationNames } from "../../locations/location-names.ts";
import type { ChildView } from "../children-data.ts";
import { ChildRenameInvalid } from "../children-operations.ts";

const places = fromStore(locationNames.app);
const items = fromStore(itemNames.app);

const labels = $derived({
	unknownHome: "Unknown home",
	noHat: "No hat",
	unknownHat: "Unknown hat",
	male: /* @wc-context: Child gender */ "Male",
	female: /* @wc-context: Child gender */ "Female",
	light: /* @wc-context: Child skin tone */ "Light",
	dark: /* @wc-context: Child skin tone */ "Dark",
	gender: "Gender",
	skin: "Skin tone",
	stage: "Development stage",
	days: "Days old",
	hat: "Hat",
	stages: ["Newborn", "Baby", "Crawler", "Toddler"],
	stale: "The save or selection changed. Reload the current value.",
	invalid: "Choose valid child details.",
	failures: {
		opaque: "This custom child class is read-only.",
		homes:
			"Opaque or repeated home data prevents checking child identities safely.",
		nameMissing: "This child has a missing or ambiguous saved name.",
		parentMissing: "This child's saved parent is missing or ambiguous.",
		location: "Renaming children in this location type is unsupported.",
		dictionaries: "A farmer's friendship or gift-history keys are ambiguous.",
		details:
			"Choose valid child details and a whole-number age between 0 and 2147483646.",
		changed: "This child changed. Reload the current details.",
		crib: "Restore a crib in this home before choosing a younger development stage.",
		hatAge:
			"Hats can be equipped on toddlers. Choose Remove hat before making this child younger.",
		load: "The hat catalog could not be loaded. Please try again.",
		unsupported: "Choose a supported hat from the catalog.",
		rename: "Choose a valid child rename.",
		invalidName:
			"Enter a name without surrounding whitespace, control characters or invisible formatting marks.",
		reopen: "This child changed. Reopen the rename form.",
		collision:
			"That name already identifies a character or saved relationship. Choose another name.",
		removed: "This child is no longer available.",
	} satisfies Record<ChildRenameInvalid["problem"], string>,
});
export function childLabels() {
	return labels;
}

export function childHome(id: string | undefined) {
	return id === undefined
		? labels.unknownHome
		: locationLabel(id, places.current);
}

// Only names known to come from game data may change with the locale.
export function savedHat(hat: ChildView["hat"]) {
	if (!hat.present) return labels.noHat;
	return hat.unknown === true
		? labels.unknownHat
		: displayItemName(hat, items.current);
}

// A failed command can outlive a language switch. Keep unknown diagnostics intact.
export function childFeedback(
	failure: unknown,
	stale: boolean,
	diagnostic: string,
) {
	if (stale) return labels.stale;
	if (failure instanceof ChildRenameInvalid)
		return labels.failures[failure.problem];
	if (failure instanceof FieldValidationError) return labels.invalid;
	return diagnostic;
}

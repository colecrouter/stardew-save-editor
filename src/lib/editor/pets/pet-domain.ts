import {
	bindImmediateField,
	type ImmediateEditPort,
} from "../fields/field-binding.ts";
import {
	appearanceCaption,
	customAppearance,
	petFeedback,
	petLabels,
	petName,
	petRestriction,
} from "./i18n/pets.svelte.ts";
import type { PetAppearances } from "./pet-appearance.ts";
import type { PetView } from "./pet-data.ts";
import { setPet } from "./pet-operations.ts";

/** Bind the breed selector only once its options can identify supported pairs. */
export function createPetAppearanceField(
	view: PetView,
	model: ImmediateEditPort,
	catalog: PetAppearances,
) {
	const options = Array.from(catalog.values(), (entry) => ({
		value: entry.value,
		label: appearanceCaption(entry),
	}));
	const savedValue = view.appearance.value ?? "";
	// Retain any readable custom pair as the current selection until the user
	// chooses a vanilla replacement. Missing components still disable edits.
	if (savedValue === "")
		options.unshift({ value: "", label: petLabels().unreadable });
	else if (!catalog.has(savedValue))
		options.unshift({
			value: savedValue,
			label: customAppearance(view),
		});
	return bindImmediateField(
		model,
		{
			key: `pet:${view.key}:appearance`,
			label: petLabels().appearance,
			formatError: petFeedback,
			value: savedValue,
			available: view.appearance.available,
			reason:
				petRestriction(view.reason) ??
				(savedValue === "" ? petLabels().missingAppearance : undefined),
			options,
		},
		(value: string) => {
			// Look up opaque selector values rather than trusting JSON from the UI.
			// The operation independently validates the destination before writing.
			const choice = catalog.get(value);
			return setPet({
				petId: view.id ?? "",
				kind: "appearance",
				value: {
					petType: choice?.petType ?? "",
					breedId: choice?.breedId ?? "",
				},
			});
		},
	);
}

/** Each control captures the pet GUID, so renaming or navigating cannot retarget
 * queued input. Shared field controllers own blur grouping and error feedback. */
export function createPetFields(view: PetView, model: ImmediateEditPort) {
	return {
		name: bindImmediateField(
			model,
			{
				key: `pet:${view.key}:name`,
				label: petLabels().name,
				formatError: petFeedback,
				value: petName(view),
				available: view.supported && view.nameEditable,
				reason:
					petRestriction(view.reason) ??
					(!view.nameEditable ? petLabels().missingName : undefined),
				constraints: { required: true },
			},
			(value: string) => setPet({ petId: view.id ?? "", kind: "name", value }),
		),
		friendship: bindImmediateField(
			model,
			{
				key: `pet:${view.key}:friendship`,
				label: petLabels().friendship,
				formatError: petFeedback,
				value: view.friendship,
				available: view.supported && view.friendship !== undefined,
				reason:
					petRestriction(view.reason) ??
					(view.friendship === undefined
						? petLabels().missingFriendship
						: undefined),
				constraints: { min: 0, max: 1000, step: 1 },
			},
			(value: number) =>
				setPet({ petId: view.id ?? "", kind: "friendship", value }),
		),
	};
}

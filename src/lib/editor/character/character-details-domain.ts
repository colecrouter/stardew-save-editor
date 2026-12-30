import {
	bindImmediateField,
	type ImmediateEditPort,
} from "../fields/field-binding.ts";
import type { ImmediateField } from "../fields/immediate-field.ts";
import type { ImmutableView } from "../session/immutable-view.ts";
import {
	type CharacterDetailsView,
	setCharacterDetails,
} from "./character-details.ts";
import {
	characterFeedback,
	reason as issueLabel,
} from "./i18n/errors.svelte.ts";
import { fieldLabel, slotCount } from "./i18n/labels.svelte.ts";

/** Capture the farmer selected when descriptors were built, including queued work. */
export function createCharacterDetailsDomain(
	view: ImmutableView<CharacterDetailsView>,
	farmerId: string,
	model: ImmediateEditPort,
) {
	function field<T extends number | boolean | string>(
		key: string,
		label: string,
		value: T | undefined,
		available: boolean,
		reason?: string,
		constraints?: ImmediateField<T>["constraints"],
	): ImmediateField<T> {
		const identity = `character-details:${JSON.stringify([key === "hay" || key === "walnuts" || key === "mine" ? "shared" : farmerId, key])}`;
		return bindImmediateField(
			model,
			{
				key: identity,
				formatError: characterFeedback,
				label,
				value,
				available,
				constraints,
				reason,
			},
			(nextValue: T) =>
				setCharacterDetails({ farmerId, key, value: nextValue }),
		);
	}
	return {
		...view,
		numbers: view.numbers.map((entry) =>
			field(
				entry.key,
				fieldLabel(entry.key),
				entry.value,
				entry.available,
				issueLabel(entry.issue),
				{ min: entry.min, max: entry.max, step: 1 },
			),
		),
		wallet: view.wallet.map((entry) =>
			field(
				entry.key,
				fieldLabel(entry.key),
				entry.value,
				entry.available,
				issueLabel(entry.issue),
			),
		),
		backpack: {
			...field<string>(
				"backpack",
				fieldLabel("backpack"),
				view.backpackSize === undefined ? undefined : String(view.backpackSize),
				view.backpackAvailable,
				view.backpackAvailable ? undefined : issueLabel("capacity"),
			),
			options: [12, 24, 36].map((size) => ({
				value: String(size),
				label: slotCount(size),
			})),
		},
		cancelHouse: field<boolean>(
			"house-cancel",
			fieldLabel("house-cancel"),
			false,
			view.houseUpgrading,
		),
	};
}

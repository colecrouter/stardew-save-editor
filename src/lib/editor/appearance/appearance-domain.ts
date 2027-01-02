import {
	bindImmediateField,
	type ImmediateEditPort,
} from "../fields/field-binding.ts";
import type { ImmediateField } from "../fields/immediate-field.ts";
import type { ImmutableView } from "../session/immutable-view.ts";
import {
	type AppearanceChange,
	appearanceStyle,
	type AppearanceView,
	setAppearance,
} from "./appearance-operations.ts";
import type { FarmerAppearance } from "./farmer-appearance.ts";
import {
	appearanceCaption,
	appearanceFeedback,
	appearanceLabels,
} from "./i18n/labels.svelte.ts";
/** Bind editor-owned fields to the farmer captured when this view was projected. */
export function createAppearanceDomain(
	view: ImmutableView<AppearanceView>,
	model: ImmediateEditPort,
) {
	function field<T extends string | number>(
		key: AppearanceChange["kind"],
		value: T | undefined,
		available: boolean,
		change: (value: T) => AppearanceChange,
		constraints?: ImmediateField<T>["constraints"],
		unsupportedIndex = false,
	): ImmediateField<T> {
		const identity = `appearance:${JSON.stringify([view.farmerId, key])}`;
		return bindImmediateField(
			model,
			{
				key: identity,
				label: appearanceCaption(key),
				value,
				available,
				constraints,
				formatError: appearanceFeedback,
				// The field kind determines whether the unsupported value is an index.
				reason: available
					? undefined
					: unsupportedIndex
						? appearanceLabels().index
						: appearanceLabels().value,
			},
			(nextValue: T) => setAppearance(change(nextValue)),
		);
	}
	return {
		...view,
		reason: view.supported ? undefined : appearanceLabels().missing,
		name: field(
			"name",
			view.texts.name.value,
			view.texts.name.available,
			(value) => ({ farmerId: view.farmerId, kind: "name", value }),
			{ required: true },
		),
		favorite: field(
			"favorite",
			view.texts.favorite.value,
			view.texts.favorite.available,
			(value) => ({ farmerId: view.farmerId, kind: "favorite", value }),
			undefined,
		),
		gender: {
			...field(
				"gender",
				view.gender.value,
				view.gender.available,
				(value) => ({ farmerId: view.farmerId, kind: "gender", value }),
				undefined,
			),
			options: [
				{ value: "Male", label: appearanceLabels().male },
				{ value: "Female", label: appearanceLabels().female },
			],
		},
		numbers: (catalog: FarmerAppearance) =>
			appearanceStyle(view, catalog).map((number) =>
				field(
					number.key,
					number.value,
					number.available,
					(value) => ({ farmerId: view.farmerId, kind: number.key, value }),
					{ min: number.min, max: number.max, step: 1 },
					true,
				),
			),
		colors: view.colors.map((color) =>
			field(
				color.key,
				color.value,
				color.available,
				(value) => ({ farmerId: view.farmerId, kind: color.key, value }),
				undefined,
			),
		),
	};
}

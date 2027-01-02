import {
	bindImmediateField,
	type ImmediateEditPort,
} from "../fields/field-binding.ts";
import type { ImmediateField } from "../fields/immediate-field.ts";
import { type FarmView, setFarmSettings } from "./farm-operations.ts";
import { farmProfitLimits } from "./farm-settings.ts";
import {
	farmFeedback,
	fieldCaption,
	rewardCaption,
} from "./i18n/labels.svelte.ts";

// Creation records are read-only and never participate in field commands.
type FarmFieldValues = Readonly<
	Pick<FarmView, "name" | "profitPercent" | "monsters" | "mineRewards">
>;

/** Domain field handles keep shared farm copies and transaction construction out of controls. */
export function createFarmFields(
	view: FarmFieldValues,
	model: ImmediateEditPort,
) {
	function field<
		K extends "name" | "profitPercent" | "monsters" | "mineRewards",
	>(
		property: K,

		constraints?: ImmediateField<FarmFieldValues[K]>["constraints"],
	): ImmediateField<FarmFieldValues[K]> {
		const key = `farm:${property}`;
		return bindImmediateField(
			model,
			{
				key,
				label: fieldCaption(property),
				formatError: (failure) => farmFeedback(property, failure),
				value: view[property],
				available: true,
				constraints,
			},
			(value: FarmFieldValues[K]) => setFarmSettings({ [property]: value }),
		);
	}
	const mineRewards = field("mineRewards");
	const choices = [
		{ value: "Default", label: rewardCaption("Default") },
		{ value: "Remixed", label: rewardCaption("Remixed") },
	];
	// An imported custom mode stays visible until the user explicitly replaces it.
	if (!choices.some((choice) => choice.value === view.mineRewards))
		choices.unshift({
			value: view.mineRewards,
			label: rewardCaption(view.mineRewards),
		});
	return {
		name: field("name", { required: true }),
		profitPercent: field(
			"profitPercent",

			farmProfitLimits,
		),
		monsters: field("monsters"),
		mineRewards: { ...mineRewards, options: choices },
	};
}

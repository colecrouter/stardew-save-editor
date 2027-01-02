import { sessionFeedback } from "../../session/i18n/errors.svelte.ts";
import type { FarmSettings } from "../farm-operations.ts";
import { farmProfitLimits, FarmSettingsInvalid } from "../farm-settings.ts";

const labels = $derived({
	name: "Farm name",
	profitPercent: "Profit margin (%)",
	monsters: "Spawn monsters on the farm",
	mineRewards: "Mine rewards",
} satisfies Record<keyof FarmSettings, string>);

export function fieldCaption(property: keyof FarmSettings) {
	return labels[property];
}

// Saved strings are identifiers. Localizing the option does not change
// the submitted value, including an unknown imported mode.
export function rewardCaption(value: string) {
	switch (value) {
		case /* @wc-ignore */ "Default":
			return /* @wc-context: Mine reward mode */ "Normal";
		case /* @wc-ignore */ "Remixed":
			return /* @wc-context: Mine reward mode */ "Remixed";
		default:
			return /* @wc-context: Custom mine reward mode */ `Custom (${value})`;
	}
}

// A field sends exactly one declared key, so a rejected Farm request can
// only describe that field. Queue and session failures use the shared session messages.
export function farmFeedback(
	property: keyof FarmSettings,
	failure: { readonly message: string },
) {
	if (!(failure instanceof FarmSettingsInvalid))
		return sessionFeedback(failure);
	switch (property) {
		case "name":
			return "Enter a farm name.";
		case "profitPercent":
			return `Enter a profit percentage from ${farmProfitLimits.min} to ${farmProfitLimits.max}.`;
		case "monsters":
			return "Choose whether monsters spawn on the farm.";
		case "mineRewards":
			return "Choose normal or remixed mine rewards.";
	}
}

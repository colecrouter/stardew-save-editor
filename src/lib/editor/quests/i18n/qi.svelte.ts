import { fromStore } from "svelte/store";

import { SEASONS } from "../../calendar/calendar.ts";
import { formatDate } from "../../calendar/i18n/calendar.svelte.ts";
import { qiText } from "../game-text.ts";
import { type QiIssue, QiOrderInvalid } from "../qi-order-operations.ts";

const translations = fromStore(qiText.app);
const messages = $derived({
	templates: "Qi order templates are required to edit this order.",
	imported: "Imported orders without a supported template remain unchanged.",
	containers: "The shared order containers are unsupported.",
	ambiguous: "This order has ambiguous or unsupported saved records.",
	unsupportedObjective: "This challenge cannot be created by this editor.",
	journal: "Claim or dismiss this order in the in-game journal.",
	rules: "This order's rule state cannot be cancelled safely.",
	date: "A valid world date is required to create an order.",
	full: "The board has no safely available offer slot.",
	action: "Choose a valid Qi order action.",
	load: "Could not load Qi order templates.",
	unsupported: "This Qi challenge is unsupported.",
	offer: "This order cannot be offered safely.",
	requirements: "A valid world date and template are required.",
	accept: "This order cannot be made active safely.",
	cancel: "This order cannot be cancelled safely.",
	missing: "This active order is unavailable.",
} satisfies Record<QiIssue, string>);
export function qiReason(issue: QiIssue | undefined) {
	return issue !== undefined ? messages[issue] : undefined;
}
export function qiError(failure: { readonly message: string }) {
	return failure instanceof QiOrderInvalid
		? messages[failure.issue]
		: failure.message;
}

// Only templates have game translations. Plain imported text and custom IDs
// remain searchable and visible, even when the catalog fails to load.
export function qiName(
	key: string,
	fallback: string,
	text = translations.current,
) {
	const translated = key === "" ? undefined : text[key]?.name;
	return translated === undefined || translated.trim() === ""
		? fallback
		: translated;
}
export function qiDescription(
	key: string,
	fallback: string | undefined,
	known: boolean,
	text: typeof translations.current,
) {
	const translated = known && key !== "" ? text[key]?.description : undefined;
	if (translated !== undefined && translated.trim() !== "") return translated;
	return fallback ?? "Saved special order";
}
export function qiOffer(name: string) {
	return `Offer ${name}`;
}
export function qiActivation(
	eviction: { key: string; name: string } | undefined,
	text: typeof translations.current,
) {
	if (!eviction)
		return "Start this challenge immediately, bypassing the weekly board acceptance limit. Rewards must be earned in-game.";
	const name = qiName(eviction.key, eviction.name, text);
	return `Start this challenge immediately, bypassing the weekly board acceptance limit. ${name} will be removed from the board. Rewards must be earned in-game.`;
}
// Saved deadlines count from day zero. Calendar rendering expects a one-based
// day and year, with four 28-day seasons per year.
export function qiDeadline(value: number | undefined) {
	if (value === undefined || value < 0 || !Number.isSafeInteger(value))
		return "—";
	const season = SEASONS[Math.floor(value / 28) % 4];
	if (season === undefined) return "—";
	return formatDate({
		season,
		day: (value % 28) + 1,
		year: Math.floor(value / 112) + 1,
	});
}
// These IDs belong to the game. Leave future duration names unchanged.
export function qiDuration(duration: string | undefined) {
	switch (duration) {
		case undefined:
			return "—";
		case /* @wc-ignore */ "Week":
			return "One-week challenge";
		case /* @wc-ignore */ "TwoWeeks":
			return "Two-week challenge";
		case /* @wc-ignore */ "Month":
			return "One-month challenge";
		case /* @wc-ignore */ "ThreeDays":
			return "Three-day challenge";
		case /* @wc-ignore */ "OneDay":
			return "One-day challenge";
		default:
			return duration;
	}
}

import { formatDate } from "../../calendar/i18n/calendar.svelte.ts";
import { villagerName } from "../../relationships/i18n/relationships.svelte.ts";
import type {
	PregnancyComparison,
	PregnancyReview,
	PregnancyState,
} from "../pregnancy-review.ts";

// Keep static captions reactive when the language changes.
const labels = $derived({ otherFarmer: "Other farmer" });

// A farmer can choose a name identical to a villager's key.
export function spouseName(name: string | undefined, villager: boolean) {
	if (name === undefined) return labels.otherFarmer;
	return villager ? villagerName(name) : name;
}

export function pregnancyHistory(detail: PregnancyReview) {
	const spouse = spouseName(detail.spouse, detail.villager);
	return detail.expecting
		? `Set ${spouse} baby due date`
		: `End pregnancy with ${spouse}`;
}

// A missing couple, a cleared date and an unsupported saved date are distinct.
function value(
	state: PregnancyState | undefined,
	field: PregnancyComparison["field"],
) {
	if (!state) return "No marriage";
	if (field === "expecting") return state.expecting ? "Yes" : "No";
	if (state.due) return formatDate(state.due);
	return state.expecting ? "Unsupported due date" : "No due date set";
}

export function pregnancyRow(change: PregnancyComparison) {
	const spouse = spouseName(change.spouse, change.villager);
	const label = `Family planning with ${spouse}`;
	return {
		label:
			change.field === "couple"
				? label
				: change.field === "expecting"
					? "Expecting a baby"
					: "Baby due date",
		context:
			change.field === "couple"
				? change.farmer
				: /* @wc-include */ `${change.farmer} · ${label}`,
		before: value(change.before, change.field),
		after: value(change.after, change.field),
	};
}

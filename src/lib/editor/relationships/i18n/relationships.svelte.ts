import { sessionFeedback } from "../../session/i18n/errors.svelte.ts";
import { RelationshipInvalid } from "../relationship-operations.ts";

// Only these game keys need translated display names. Keep unknown names
// verbatim, including strings inherited by ordinary JavaScript objects.
const villagers = $derived({
	Wizard: "Wizard",
	Dwarf: "Dwarf",
	Robin: "Robin",
	Leo: "Leo",
});
export function villagerName(name: string) {
	if (name === /* @wc-ignore */ "Wizard") return villagers.Wizard;
	if (name === /* @wc-ignore */ "Dwarf") return villagers.Dwarf;
	if (name === /* @wc-ignore */ "Robin") return villagers.Robin;
	if (name === /* @wc-ignore */ "Leo") return villagers.Leo;
	return name;
}
const failures = $derived({
	invalid: "Choose a valid relationship edit.",
	farmer: "Choose a farmer with an unambiguous saved identifier.",
	dictionary: "This farmer's relationship dictionary is unsupported.",
	add: "This villager is already present or cannot be added.",
	remove: "This relationship cannot be removed safely.",
	edit: "This relationship cannot be edited safely.",
	missing:
		"Not present in this farmer's save. Add the villager to edit their relationship.",
	malformed:
		"This saved relationship is malformed or has an ambiguous villager key.",
	gone: "This relationship is no longer available.",
});
export function relationshipRestrictions() {
	return failures;
}

// Preserve unrelated failures, even when their diagnostic text happens to match.
export function relationshipError(failure: { readonly message: string }) {
	if (!(failure instanceof RelationshipInvalid))
		return sessionFeedback(failure);
	const problem = failure.problem;
	return typeof problem === "string"
		? failures[problem]
		: `${villagerName(problem.name)} currently supports at most ${problem.maximum} friendship points.`;
}

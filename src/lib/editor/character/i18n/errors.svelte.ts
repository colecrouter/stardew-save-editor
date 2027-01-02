import { inventoryFeedback } from "../../inventory/i18n/errors.svelte.ts";
import { CharacterDetailsInvalid } from "../character-details.ts";
import type { CharacterIssue, characterIssues } from "../character-issues.ts";
import { CharacterInvalid } from "../character-operations.ts";

// Resolve a known failure at display time. The diagnostic string remains
// available for other consumers and unrelated errors keep their wording.
const errors = $derived({
	missing: "This saved value is missing, malformed, or ambiguous.",
	full: "The house is fully upgraded.",
	level: "The house upgrade level is unsupported.",
	tool: "No supported tool is being upgraded by Clint.",
	trash: "Collect the trash can from Clint before changing its level.",
	mail: "This farmer's saved mail flags are unsupported.",
	capacity: "This backpack has an unsupported saved capacity.",
	farmer: "This farmer does not have an unambiguous saved identifier.",
	skill: "This skill's saved experience is missing or unsupported.",
	professions: "This farmer's saved professions cannot be edited safely.",
	mastery: "This farmer's mastery stats are missing, malformed, or ambiguous.",
	settings: "Choose valid character settings.",
	request: "Choose a valid character edit.",
	size: "Choose 12, 24 or 36 backpack slots.",
	identity: "Choose an unambiguous farmer.",
	number: "Choose a valid upgrade or stat value.",
	unavailable: "This saved value is unavailable.",
	numeric: "Choose a numeric value.",
	wallet: "Choose a supported character field.",
	owner: "Choose a farmer with an unambiguous saved identifier.",
	chooseSkill: "Choose a supported skill.",
	experience: "This skill's saved experience cannot be edited safely.",
	chooseLevel: "Choose a level from 0 to 10.",
	chooseProfession: "Choose a supported profession.",
	unsafe: "This farmer's mastery stats cannot be edited safely.",
	noStats: "This farmer's mastery stats are unavailable.",
	malformed: "This mastery stat is malformed.",
} satisfies typeof characterIssues);
export function reason(issue: CharacterIssue | undefined) {
	return issue === undefined ? undefined : errors[issue];
}
export function characterFeedback(error: { readonly message: string }) {
	if (error instanceof CharacterInvalid) {
		if (error.issue === "claimed")
			return `${error.spent} claimed masteries require at least ${error.minimum} Mastery XP.`;
		return errors[error.issue];
	}
	if (error instanceof CharacterDetailsInvalid) return errors[error.issue];
	return inventoryFeedback(error);
}

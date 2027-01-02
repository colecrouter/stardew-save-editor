import { sessionFeedback } from "../../session/i18n/errors.svelte.ts";
import type { CommunityIssue, communityIssues } from "../community-issues.ts";
import { CommunityInvalid } from "../community-operations.ts";
// Match the domain diagnostics at compile time so a changed explanation also
// requires a fresh translation. Other command failures go to the session fallback.
const messages = $derived({
	alias: "The game skips rewards under this room alias",
	recipe: "Recipe rewards can crash the game",
	definition:
		"The saved definition, identity or donation flags are unsupported or ambiguous.",
	missing: "No supported saved definition was found.",
	location: "A unique supported Community Center location is required.",
	catalog: "Could not load bundle item data.",
	receivedMail: "A farmer's received mail list is unsupported.",
	pendingMail: "A farmer's pending mail is unsupported.",
	change: "Choose a valid Community Center change.",
	savedData: "The saved bundle data is unsupported.",
	progress: "This room's progression is unsupported.",
	rewardFlags: "This bundle's reward flags are unsupported.",
	unsafeReward: "This bundle has no safe reward to make available.",
	unavailableProgress: "This bundle no longer has supported progress.",
	unavailableBundle: "This bundle is no longer available.",
	donationFlags: "This bundle's donation flags are unsupported.",
	unavailableRequirement: "This requirement is no longer available.",
	membership: "The host's Joja membership is unsupported.",
	room: "Choose a supported room or Joja project.",
	theater: "Complete the five Joja projects before building the Movie Theater.",
	bundle: "Choose a supported bundle.",
	staleRequirement: "The saved requirement changed. Choose it again.",
	duplicateReward: "The Missing Bundle reward has duplicate saved keys.",
	requirements: "Choose valid bundle requirements.",
	staleBundle:
		"The bundle changed while you were editing. Reopen its requirements.",
	count: "Choose 1–12 requirements and a donation count within that range.",
	vaultPrice: "Vault bundles only support changing their price.",
	reusedSource: "A saved requirement cannot be reused twice.",
	quantity: "Choose a valid item and supported quantity.",
	vaultFinal: "Only the Vault's final gold price can change.",
	vaultFormat: "Keep the Vault's saved gold representation.",
	object: "Choose a known object or supported bundle category.",
	quality: "That item cannot satisfy the selected minimum quality.",
	completion:
		"This change would finish or reopen the bundle. Change donations separately first.",
	representation: "The saved bundle representation is unsupported.",
	slots: "The saved donation slots are unsupported.",
	resize: "The saved donation slot layout cannot be resized safely.",
} satisfies typeof communityIssues);
export function communityReason(issue: CommunityIssue | undefined) {
	return issue === undefined ? undefined : messages[issue];
}
export function communityFeedback(
	failure: { readonly message: string } | undefined,
) {
	if (!failure) return undefined;
	return failure instanceof CommunityInvalid
		? messages[failure.problem]
		: sessionFeedback(failure);
}

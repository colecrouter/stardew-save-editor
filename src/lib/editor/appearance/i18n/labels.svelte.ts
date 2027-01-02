import { sessionFeedback } from "../../session/i18n/errors.svelte.ts";
import {
	type AppearanceChange,
	AppearanceInvalid,
} from "../appearance-operations.ts";

const captions = $derived({
	name: /* @wc-context: Farmer name */ "Name",
	favorite: "Favorite thing",
	gender: "Gender",
	hair: "Hairstyle",
	skin: "Skin",
	accessory: "Accessory",
	"hair-color": "Hair color",
	"eye-color": "Eye color",
} satisfies Record<AppearanceChange["kind"], string>);

const labels = $derived({
	male: "Male",
	female: "Female",
	missing: "Choose a farmer with an unambiguous saved identifier.",
	index: "This saved appearance index is unsupported.",
	value: "This saved appearance value is unsupported.",
});
export function appearanceLabels() {
	return labels;
}
export function appearanceCaption(key: AppearanceChange["kind"]) {
	return captions[key];
}
// Translate only known appearance failures. A queue or transaction
// rejection can carry the same diagnostic but have a different cause.
const failures = $derived({
	invalid: "Choose a valid appearance value.",
	missing: "This farmer is no longer available.",
	text: "Enter a supported character name or favorite thing.",
	gender: "This saved gender cannot be edited safely.",
	color: "This saved color cannot be edited safely.",
	index: "This saved appearance index cannot be edited safely.",
	catalog: "Farmer appearance data could not be loaded.",
	hair: "This hairstyle is unavailable.",
} satisfies Record<AppearanceInvalid["issue"], string>);
export function appearanceFeedback(failure: { readonly message: string }) {
	return failure instanceof AppearanceInvalid
		? failures[failure.issue]
		: sessionFeedback(failure);
}

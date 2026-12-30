import type { EditorLocale } from "../../i18n/languages.ts";
import { nonemptyText } from "../session/plain-data.ts";
import { frenchEventVenues } from "./event-locations.ts";
import type { EventInfo } from "./Events.ts";
import french from "./translations/fr.json";

// Only editorial copy is translated here. IDs, venue keys and character
// groups stay on the original event, including when it appears several times.
type EventText = Pick<EventInfo, "name" | "description">;
type Catalog = Readonly<Record<string, Partial<EventText>>>;
const translations: Partial<Record<EditorLocale, Catalog>> = { fr: french };

export function eventText(event: EventInfo, language: EditorLocale): EventText {
	return resolveEventText(event, translations[language]?.[event.id]);
}

export function resolveEventText(
	event: EventText,
	translated: Partial<EventText> | undefined,
): EventText {
	// A partially translated entry can still supply a useful title. The
	// English description may itself be empty when the title says enough.
	return {
		name: nonemptyText(translated?.name?.trim()) ?? event.name,
		description:
			nonemptyText(translated?.description?.trim()) ?? event.description,
	};
}

// These four character names differ in the French event summaries.
// Keep the wiki's original keys for group identity and portrait assets.
const frenchCharacters = new Map([
	["Dwarf", "Nain"],
	["Leo", "Léo"],
	["Robin", "Robine"],
	["Wizard", "Sorcier"],
]);

export function eventCharacter(name: string, language: EditorLocale) {
	return language === "fr" ? (frenchCharacters.get(name) ?? name) : name;
}

// A query should keep matching the same events when the language changes.
// Accept plain-keyboard spellings of French prose, including "coeur" in
// place of "cœur". Exact saved IDs and command arguments never use this fold.
export function searchText(value: string) {
	return value
		.toLowerCase()
		.normalize("NFD")
		.replace(/\p{M}/gu, "")
		.replaceAll("œ", "oe")
		.replaceAll("’", "'");
}

export function eventSearchTerms(event: EventInfo) {
	const translated = eventText(event, "fr");
	return [
		event.id,
		event.name,
		event.description,
		event.location,
		...event.npcs,
		...event.npcs.map((name) => eventCharacter(name, "fr")),
		translated.name,
		translated.description,
		frenchEventVenues.get(event.location) ?? event.location,
	].map(searchText);
}

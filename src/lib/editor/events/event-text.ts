import { localizedTable } from "$lib/i18n/resources.svelte.ts";
import { ResourceRequest } from "$lib/shared/resource-request.ts";

import { frenchLocationNames } from "../locations/location-names.ts";
import { nonemptyText } from "../session/plain-data.ts";
import { type EventInfo, VanillaEvents } from "./Events.ts";

// Only editorial copy is translated here. IDs, venue keys and character
// groups stay on the original event, including when it appears several times.
type EventText = Pick<EventInfo, "name" | "description">;
type Catalog = Readonly<Record<string, Partial<EventText>>>;
interface EventCopy {
	summaries: Catalog;
	venues: ReadonlyMap<string, string>;
	characters: ReadonlyMap<string, string>;
}
const original: EventCopy = {
	summaries: {},
	venues: new Map(),
	characters: new Map(),
};

// Venue fallbacks belong to the editorial catalog. Missing game keys must
// not substitute English map labels for translated wiki captions.
export const eventCopy = localizedTable<EventCopy>(
	{
		fr: async () => {
			const [summaries, venues, names] = await Promise.all([
				import("./translations/fr.json"),
				import("./event-locations.ts"),
				frenchLocationNames.promise.catch(() => ({})),
			]);
			return {
				summaries: summaries.default,
				venues: venues.frenchEventVenues(names),
				characters: frenchCharacters,
			};
		},
	},
	original,
);

export function eventLocation(venue: string, copy: EventCopy) {
	return copy.venues.get(venue) ?? venue;
}
export function eventText(event: EventInfo, copy: EventCopy): EventText {
	return resolveEventText(event, copy.summaries[event.id]);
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

export function eventCharacter(name: string, copy: EventCopy) {
	return copy.characters.get(name) ?? name;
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

export function eventSearchTerms(event: EventInfo, copy: EventCopy) {
	const translated = eventText(event, copy);
	return [
		event.id,
		event.name,
		event.description,
		event.location,
		...event.npcs,
		...event.npcs.map((name) => eventCharacter(name, copy)),
		translated.name,
		translated.description,
		eventLocation(event.location, copy),
	].map(searchText);
}

// Build the bilingual index only on first search. Its keys and terms stay
// stable across language switches and repeated appearances in NPC groups.
export const eventSearchIndex = new ResourceRequest(async () => {
	const copy = await eventCopy.forLanguage("fr");
	return new Map(
		VanillaEvents.map((event) => [event.id, eventSearchTerms(event, copy)]),
	);
});

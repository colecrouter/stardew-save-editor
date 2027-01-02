import { ResourceRequest } from "$lib/shared/resource-request.ts";

import { nonemptyText } from "../session/plain-data.ts";
import {
	type EventCopy,
	EventCopyResource,
	type EventText,
} from "./event-copy.svelte.ts";
import { type EventInfo, VanillaEvents } from "./Events.ts";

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
	const copy = await new EventCopyResource({ current: "fr" }).promise;
	return new Map(
		VanillaEvents.map((event) => [event.id, eventSearchTerms(event, copy)]),
	);
});

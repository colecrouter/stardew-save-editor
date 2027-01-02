import { nonemptyText } from "../session/plain-data.ts";
import type { EventCopy, EventText } from "./event-copy.svelte.ts";
import type { EventInfo } from "./Events.ts";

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
		...event.npcs.map((name) => eventCharacter(name, copy)),
		translated.name,
		translated.description,
		eventLocation(event.location, copy),
	].map(searchText);
}

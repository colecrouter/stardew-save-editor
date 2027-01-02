import type { EditorLocale } from "$lib/i18n/languages.ts";

import { LocationNames } from "../locations/location-names.svelte.ts";
import type { EventInfo } from "./Events.ts";
// Only editorial copy is translated here. IDs, venue keys and character
// groups stay on the original event, including when it appears several times.
export type EventText = Pick<EventInfo, "name" | "description">;
type Catalog = Readonly<Record<string, Partial<EventText>>>;
export interface EventCopy {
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
export class EventCopyResource {
	constructor(
		private readonly language: { readonly current: EditorLocale },
		private readonly locations = new LocationNames(language),
	) {}
	readonly promise = $derived.by(() => {
		const locale = this.language.current;
		if (locale !== "fr") return Promise.resolve(original);
		return Promise.all([
			import("./translations/fr.json"),
			import("./event-locations.ts"),
			this.locations.promise,
		])
			.then(([summaries, venues, names]): EventCopy => ({
				summaries: summaries.default,
				venues: venues.frenchEventVenues(names),
				characters: venues.frenchCharacters,
			}))
			.catch(() => original);
	});
}

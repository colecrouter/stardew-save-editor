import type { EditorLocale } from "$lib/i18n/languages.ts";
import { LocalizedResource } from "$lib/shared/localized-resource.svelte.ts";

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

// Venue fallbacks belong to the editorial catalog. Missing game location keys
// degrade to the French editorial captions, but failing to load the French
// translation tables must reject so the UI reports the failure and offers retry
// instead of silently displaying English event copy.
export class EventCopyResource {
	readonly #locations;
	readonly #resource;

	constructor(
		language: { readonly current: EditorLocale },
		locations = new LocationNames(language),
	) {
		this.#locations = locations;
		this.#resource = new LocalizedResource(language, (locale) =>
			this.load(locale),
		);
	}

	load(locale: EditorLocale): Promise<EventCopy> {
		if (locale !== "fr") return Promise.resolve(original);
		return Promise.all([
			import("./translations/fr.json"),
			import("./event-locations.ts"),
			this.#locations.promise,
		]).then(([summaries, venues, names]): EventCopy => ({
			summaries: summaries.default,
			venues: venues.frenchEventVenues(names),
			characters: venues.frenchCharacters,
		}));
	}

	get promise() {
		return this.#resource.promise;
	}

	retry() {
		this.#resource.retry();
	}
}

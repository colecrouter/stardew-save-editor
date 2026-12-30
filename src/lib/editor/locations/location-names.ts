import { localizedNames } from "$lib/i18n/resources.svelte.ts";
import { ResourceRequest } from "$lib/shared/resource-request.ts";

type Names = Readonly<Record<string, string>>;

const english = new ResourceRequest<Names>(
	async () => (await import("$resources/location-names-en")).default,
);
// Event venues use editorial fallbacks where the French export has no key.
export const frenchLocationNames = new ResourceRequest<Names>(
	async () => (await import("$resources/location-names-fr")).default,
);
export const locationNames = localizedNames(english, frenchLocationNames);

// Only exact vanilla IDs are safe to resolve. A mod or player can supply
// arbitrary names, including inherited JavaScript property names.
export function displayLocationName(id: string, names: Names): string {
	return Object.hasOwn(names, id) ? (names[id] ?? id) : id;
}

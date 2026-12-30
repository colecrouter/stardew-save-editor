import { ResourceRequest } from "$lib/shared/resource-request.ts";

export const locationWeather = new ResourceRequest(
	async () => (await import("$resources/location-weather")).default,
);

/** Unknown names or changed location classes have no safe vanilla context inference. */
export function locationWeatherContext(location: {
	name: string;
	$type?: string;
}): string | undefined {
	const metadata = locationWeather.required;
	const known = Object.hasOwn(metadata, location.name)
		? metadata[location.name]
		: undefined;
	return known?.type ===
		(location.$type?.split(/[.+]/).at(-1) ?? "GameLocation")
		? known.context
		: undefined;
}

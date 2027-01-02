import { displayLocationName } from "../location-names.svelte.ts";

// FarmHouse has no DisplayName in Data/Locations. Keep the editor's labels
// for common homes available even with resource bundles predating extraction.
const homes = $derived({
	farm: "Farm",
	house: "Farmhouse",
	cabin: "Cabin",
});

type Places = Readonly<Record<string, string>>;
export function locationLabel(id: string, places: Places) {
	if (Object.hasOwn(places, id)) return displayLocationName(id, places);
	switch (id) {
		case /* @wc-ignore */ "Farm":
			return homes.farm;
		case /* @wc-ignore */ "FarmHouse":
			return homes.house;
		case /* @wc-ignore */ "Cabin":
			return homes.cabin;
		default:
			return id;
	}
}

// Storage and the map join nested interiors with this separator. Translate
// only complete location keys, never substrings of a custom location name.
export function locationPathLabel(path: string, places: Places) {
	return path
		.split(" / ")
		.map((id) => locationLabel(id, places))
		.join(" / ");
}

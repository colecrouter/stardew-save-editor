import { displayLocationName } from "../location-names.svelte.ts";

// FarmHouse has no DisplayName in Data/Locations. Keep common home labels
// available for IDs without game text and while a failed download is retried.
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

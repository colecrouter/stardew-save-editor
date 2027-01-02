import { locationWeather } from "../calendar/locationWeather.ts";
import { characterNames } from "../family/reserved-character-names.ts";
import { buildingDefinitions } from "../farm/animalBuildingData.ts";
import { collectionResource } from "../progress/collection-catalog.ts";
import { recipeCatalog } from "../progress/recipe-data.ts";

// Every committed snapshot projects these sections synchronously. Await the
// required indexes once at file open, before publishing any partial state.
// Each owner caches successful loads and retries failures on the next open.
export async function prepareProjectionResources() {
	await Promise.all([
		locationWeather.promise,
		characterNames.promise,
		buildingDefinitions.promise,
		collectionResource.promise,
		recipeCatalog.promise,
	]);
}

import { describe, expect, it } from "vitest";

import { locationWeatherContext } from "$lib/editor/calendar/locationWeather";

// Map extraction cases now run against the .NET generator. These assertions
// retain the browser's conservative interpretation of the generated catalog.
describe("location weather metadata", () => {
	it("recognizes shipped contexts but conservatively skips unknown names and changed classes", () => {
		expect(
			locationWeatherContext({ name: "Forest", $type: "StardewValley.Forest" }),
		).toBe("Default");
		expect(
			locationWeatherContext({
				name: "IslandWest",
				$type: "StardewValley.IslandWest",
			}),
		).toBe("Island");
		expect(
			locationWeatherContext({ name: "Desert", $type: "StardewValley.Desert" }),
		).toBe("Desert");
		expect(locationWeatherContext({ name: "Backwoods" })).toBe("Default");
		expect(
			locationWeatherContext({
				name: "CustomFarm",
				$type: "StardewValley.Farm",
			}),
		).toBeUndefined();
		expect(
			locationWeatherContext({
				name: "Forest",
				$type: "StardewValley.CustomForest",
			}),
		).toBeUndefined();
		expect(locationWeatherContext({ name: "__proto__" })).toBeUndefined();
	});
});

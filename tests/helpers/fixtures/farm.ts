import { editorFixture } from "./document.ts";

// Start with saved calendar mirrors and weather fields so history compares
// real prior values for the fields the calendar command can edit.
export function calendarFarmFixture() {
	const document = editorFixture();
	const game = document.SaveGame;
	game.player.stats = { Values: [{ key: "daysPlayed", value: 1 }] };
	for (const farmer of [game.player, ...game.farmhands]) {
		farmer.dayOfMonthForSaveGame = 1;
		farmer.seasonForSaveGame = 0;
		farmer.yearForSaveGame = 1;
	}
	Object.assign(game, {
		isRaining: false,
		isSnowing: false,
		isLightning: false,
		isDebrisWeather: false,
		weatherForTomorrow: "Sun",
	});
	return document;
}

// Start beyond the opening weather locks with two targets so reorder and
// duplicate-identity cases can distinguish records by location and tile.
export function calendarSoilFixture() {
	const document = calendarFarmFixture();
	const game = document.SaveGame;
	game.dayOfMonth = 6;
	game.player.stats = { Values: [{ key: "daysPlayed", value: 6 }] };
	const farm = game.locations?.find(
		(location) => location?.$type === "StardewValley.Farm",
	);
	if (farm?.$type !== "StardewValley.Farm") throw new Error("Missing farm");
	farm.isOutdoors = true;
	farm.terrainFeatures = [1, 2].map((x) => ({
		key: { X: x, Y: 1 },
		value: { $type: "StardewValley.TerrainFeatures.HoeDirt", state: 0 },
	}));
	return document;
}

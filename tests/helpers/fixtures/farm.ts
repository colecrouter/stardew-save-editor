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

import {
	barnXml,
	coopXml,
	PLAYER_ID,
	withAnimalBuildings,
} from "../../helpers/animalBuildings.ts";

// Use the same length-preserving animal IDs and mirrored XML records as the
// game fixture. The host and two base locations are enough to open the editor.
export function animalBuildingSaveXml(
	buildings = [coopXml(), barnXml()],
): string {
	const xml = `<SaveGame xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
		<player>
			<name>Host</name><farmName>Farm</farmName><money>10</money>
			<UniqueMultiplayerID>${PLAYER_ID}</UniqueMultiplayerID><items />
		</player>
		<farmhands />
		<year>1</year><currentSeason>spring</currentSeason><dayOfMonth>1</dayOfMonth>
		<uniqueIDForThisGame>1</uniqueIDForThisGame><gameVersion>1.6.8</gameVersion>
		<locations>
			<GameLocation xsi:type="Farm">
				<name>Farm</name><animals /><SerializableDictionaryOfInt64FarmAnimal />
				<buildings></buildings>
			</GameLocation>
			<GameLocation xsi:type="FarmHouse"><name>FarmHouse</name></GameLocation>
		</locations>
	</SaveGame>`;
	return withAnimalBuildings(xml, buildings);
}

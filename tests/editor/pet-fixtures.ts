import type { SavedPet } from "../../src/lib/editor/pets/pet-data.ts";
import type { SaveDocument } from "../../src/lib/editor/session/domain.ts";
import { documentFixture } from "../helpers/fixtures/document.ts";

export const catId = "8a408e26-a044-4cba-ade7-1b53565265d0";
export const dogId = "8a408e26-a044-4cba-ade7-1b53565265d1";

/** Fixture access uses its authored layout rather than production discovery.
 * A discovery bug must fail feature assertions, not hide the test subject. */
export function fixtureFarm(document: SaveDocument) {
	const farm = document.SaveGame.locations?.[0];
	if (farm?.$type !== "StardewValley.Farm")
		throw new Error("Missing fixture farm");
	return farm;
}

export function fixturePet(document: SaveDocument, id = catId): SavedPet {
	const farm = fixtureFarm(document);
	const cabin = farm.buildings?.[1];
	const indoors =
		cabin && cabin.$type !== "$unknown" ? cabin.indoors : undefined;
	const pet =
		id === catId
			? farm.characters?.[0]
			: indoors && indoors.$type !== "$unknown"
				? indoors.characters?.[0]
				: undefined;
	if (pet?.$type !== "StardewValley.Characters.Pet" || pet.guid !== id)
		throw new Error(`Missing fixture pet ${id}`);
	return pet;
}

// Keep GUID, bowl assignment and daily player records distinct. The generated
// model uses arrays, bigint dictionary keys and null for a missing hat/interior.
export function savedPet(guid = catId, name = "Miso"): SavedPet {
	return {
		$type: "StardewValley.Characters.Pet",
		guid,
		name,
		petType: "Cat",
		whichBreed: "0",
		friendshipTowardFarmer: 400,
		homeLocationName: "Farm",
		lastPetDay: [{ key: 1234567890123456789n, value: 23 }],
		grantedFriendshipForPet: true,
		timesPet: 5,
		CurrentBehavior: "Sleep",
		hat: null,
		modData: [{ key: "opaque", value: "007" }],
	};
}

export function withPets(document: SaveDocument = documentFixture()) {
	// Cover outdoor and nested indoor pets with identical names and distinct IDs.
	// Unknown fields on known classes remain extension data through the codec.
	document.SaveGame.locations = [
		{
			$type: "StardewValley.Farm",
			name: "Farm",
			characters: [
				savedPet(),
				{ $type: "StardewValley.NPC", name: "Robin", future: "keep" },
			],
			buildings: [
				{
					$type: "StardewValley.Buildings.PetBowl",
					buildingType: "Pet Bowl",
					id: "8a408e26-a044-4cba-ade7-1b53565265d2",
					petGuid: catId,
					watered: true,
					indoors: null,
				},
				{
					$type: "StardewValley.Buildings.Building",
					buildingType: "Cabin",
					id: "8a408e26-a044-4cba-ade7-1b53565265d3",
					indoors: {
						$type: "StardewValley.Locations.Cabin",
						name: "Cabin",
						characters: [
							{
								...savedPet(dogId, "Miso"),
								petType: "Dog",
								whichBreed: "custom-breed",
							},
						],
					},
				},
			],
		},
	];
	return document;
}

import { editorFixture } from "./document.ts";

export function backpackFixture() {
	const document = editorFixture();
	// Keep the two read-only tool families and the editable item at distinct
	// positions. Empty slots let a reorder move identities across blank space.
	document.SaveGame.player.items = [
		{
			$type: "StardewValley.Tools.MeleeWeapon",
			itemId: "0",
			name: "Rusty Sword",
			stack: 1,
		},
		{
			$type: "StardewValley.Tools.Pickaxe",
			itemId: "Pickaxe",
			name: "Pickaxe",
			stack: 1,
		},
		null,
		null,
		{
			$type: "StardewValley.Object",
			itemId: "24",
			bigCraftable: false,
			category: -75,
			name: "Parsnip",
			stack: 1,
			quality: 1,
			price: 35,
			edibility: 10,
			modData: [{ key: "example/keep", value: "007" }],
		},
		null,
	];
	return document;
}

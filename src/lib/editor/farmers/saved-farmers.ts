import type { Farmer, SaveDocument } from "../session/domain.ts";

// Saved farmer and slot lenses have no runtime dependency on mutation dispatch.
// Inventory adapters can share them without importing the domain dispatcher.
export const farmers = (document: SaveDocument) =>
	[document.SaveGame.player, ...document.SaveGame.farmhands].filter(
		(farmer): farmer is Farmer => farmer !== null,
	);

export { isAbsentSavedValue as emptySlot } from "../session/plain-data.ts";

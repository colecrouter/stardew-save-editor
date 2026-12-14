import { type Farmer, farmers, type SaveDocument } from "../session/domain.ts";
import { nonemptyText } from "../session/plain-data.ts";
import { readFishing } from "./fishing-operations.ts";
import type { RecipeFarmerView } from "./recipe-operations.ts";
import { readOtherShipments, readShipments } from "./shipment-operations.ts";

export interface ProgressCollectionsFarmer {
	farmerId: string;
	name: string;
	shipments: ReturnType<typeof readShipments>;
	otherShipments: ReturnType<typeof readOtherShipments>;
	fishing: ReturnType<typeof readFishing>;
}

function projectCollections(
	farmer: Farmer,
	recipe: RecipeFarmerView,
): ProgressCollectionsFarmer {
	// All collection views need a supported farmer with a displayable name.
	const name = nonemptyText(farmer.name);
	const readable = recipe.supported && name !== undefined;
	return {
		farmerId: farmer.UniqueMultiplayerID?.toString() ?? "",
		name: name ?? "Unnamed farmer",
		shipments: readable ? readShipments(farmer) : [],
		otherShipments: readable ? readOtherShipments(farmer) : [],
		fishing: readable ? readFishing(farmer) : [],
	};
}

/** Saved collection controls use the small synchronous membership table. */
export function readProgressCollections(
	document: SaveDocument,
	recipes: RecipeFarmerView[],
) {
	return farmers(document).map((farmer, index) => {
		const recipe = recipes[index];
		// Recipe and collection views use the same saved farmer ordering.
		if (!recipe)
			throw new Error("Progress collection projection is incomplete.");
		return projectCollections(farmer, recipe);
	});
}

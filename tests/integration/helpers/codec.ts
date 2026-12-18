import { Schema } from "effect";

import {
	type T_StardewValley_Farmer,
	type T_StardewValley_GameLocation,
	type Value,
	XmlSchema,
} from "../../../generated/save-format/save.ts";
import {
	isHostFarmer,
	type SaveDocument,
} from "../../../src/lib/editor/session/domain.ts";
// Decode each supplied XML document through the real codec. Vite's raw loader
// retains the BOM that production byte decoding strips before parsing.
export const parser = {
	parse(xml: string): SaveDocument {
		const saved = Schema.decodeSync(XmlSchema)(xml.replace(/^\uFEFF/u, ""));
		const { player, farmhands } = saved;
		// A fixture must meet the same editor envelope as a production import.
		if (!player || !isHostFarmer(player) || !Array.isArray(farmhands))
			throw Error("Invalid editor fixture envelope");
		return { SaveGame: { ...saved, player, farmhands } };
	},
};
export const exportDocument = (document: SaveDocument) =>
	Schema.encodeSync(XmlSchema)(document.SaveGame);

// Full-save integration assertions can rely on the public fixture's populated roots.
type KnownProperties<T> = {
	[
		K in keyof T as string extends K ? never : number extends K ? never : K
	]: T[K];
};
export type FixtureSave = Omit<
	KnownProperties<Value>,
	"player" | "locations" | "farmhands"
> & {
	player: T_StardewValley_Farmer;
	locations: Exclude<T_StardewValley_GameLocation, { $type: "$unknown" }>[];
	farmhands: T_StardewValley_Farmer[];
};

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
import { getFixtureBaseline } from "../../helpers/fixture-context.ts";

// Use the production codec, including equipment types and XML normalization.

// Vitest provides the public baseline decoded once for the run. Standalone Node
// callers and modified XML use a small local cache; every caller gets a clone.
const parsedFixtures = new Map<string, SaveDocument>();
export const parser = {
	parse(xml: string): SaveDocument {
		// Vite's raw loader retains the BOM while TextDecoder removes it. Both
		// entry paths must address the same prepared baseline and codec input.
		if (xml.charCodeAt(0) === 0xfeff) xml = xml.slice(1);
		const cached = getFixtureBaseline(xml) ?? parsedFixtures.get(xml);
		const saved = cached?.SaveGame ?? Schema.decodeSync(XmlSchema)(xml);
		const { player, farmhands } = saved;
		// Real-save fixtures must meet the same editor envelope as production imports.
		if (!player || !isHostFarmer(player) || !Array.isArray(farmhands))
			throw Error("Invalid editor fixture envelope");
		if (cached) return structuredClone(cached);
		const document: SaveDocument = {
			SaveGame: { ...saved, player, farmhands },
		};
		// Bound fixture retention while keeping each test's mutable document isolated.
		parsedFixtures.set(xml, structuredClone(document));
		if (parsedFixtures.size > 4) {
			const oldest = parsedFixtures.keys().next().value;
			if (oldest !== undefined) parsedFixtures.delete(oldest);
		}
		return document;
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

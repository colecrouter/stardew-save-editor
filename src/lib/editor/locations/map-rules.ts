import catalog from "$generated/farm-map-rules.json";

import type { SaveDocument } from "../session/domain.ts";

// Match the vanilla farm IDs to their exported map names. Meadowlands uses
// the named additional-farm ID in the save, alongside the older numeric IDs.
const vanillaFarmMaps = {
	"0": "Farm",
	"1": "Farm_Fishing",
	"2": "Farm_Foraging",
	"3": "Farm_Mining",
	"4": "Farm_Combat",
	"5": "Farm_FourCorners",
	"6": "Farm_Island",
	MeadowlandsFarm: "Farm_Ranching",
} as const;

/** Published vanilla farm layouts supported by the viewport. */
export type FarmMap = keyof typeof catalog;
const farmMapsByLayout: ReadonlyMap<string, FarmMap> = new Map(
	Object.entries(vanillaFarmMaps),
);

function isPublishedMap(name: string): name is FarmMap {
	return Object.hasOwn(catalog, name);
}

/** Resolve the same asset key for the raster and command-side masks. */
export function farmMapForLayout(
	layout: string | undefined,
	greenhouseMoved?: boolean,
): FarmMap | undefined {
	const name = farmMapsByLayout.get((layout ?? "0").trim());
	if (name !== undefined && greenhouseMoved === true) {
		// The asset generator publishes a variant only for layouts where the
		// game replaces the original greenhouse site after a move.
		const variant = `${name}_GreenhouseMoved`;
		if (isPublishedMap(variant)) return variant;
	}
	return name;
}

/** Static rules shared by preview and Apply without loading any artwork. */
export interface FarmMapRules {
	readonly width: number;
	readonly height: number;
	/** Tiles cleared by the base map. Saved records are checked separately. */
	readonly placement: ReadonlySet<number>;
	readonly buildable: ReadonlySet<number>;
	/** Passable Back-layer tiles marked Diggable and clear of static scenery. */
	readonly diggable: ReadonlySet<number>;
	readonly water: ReadonlySet<number>;
	/** Buildings-layer Passable tiles prevent crab-pot placement on water. */
	readonly noCrabPots: ReadonlySet<number>;
	/** Back-layer NoSpawn restrictions for wild vegetation. */
	readonly noTrees: ReadonlySet<number>;
	readonly noGrass: ReadonlySet<number>;
	readonly noSprinklers: ReadonlySet<number>;
}

const rulesByMap = new Map<FarmMap, FarmMapRules>();
export function rulesForMap(name: FarmMap): FarmMapRules {
	const cached = rulesByMap.get(name);
	if (cached) return cached;
	const source = catalog[name];
	// Expand inclusive ranges once per layout. Most edits only need one map.
	const unpack = (ranges: readonly number[]) => {
		const mask = new Set<number>();
		for (let i = 0; i < ranges.length; i += 2) {
			const start = ranges[i];
			const end = ranges[i + 1];
			if (start === undefined || end === undefined)
				throw new Error("Invalid generated farm map range.");
			for (let index = start; index <= end; index++) mask.add(index);
		}
		return mask;
	};
	const rules = {
		width: source.width,
		height: source.height,
		placement: unpack(source.placement),
		buildable: unpack(source.buildable),
		diggable: unpack(source.diggable),
		water: unpack(source.water),
		noCrabPots: unpack(source.noCrabPots),
		noTrees: unpack(source.noTrees),
		noGrass: unpack(source.noGrass),
		noSprinklers: unpack(source.noSprinklers),
	};
	rulesByMap.set(name, rules);
	return rules;
}

/** Select rules from the current farm record when a command is applied. */
export function rulesForSavedFarm(
	document: SaveDocument,
	locationIndex: number,
) {
	const { locations, whichFarm } = document.SaveGame;
	const farm = locations?.[locationIndex];
	if (farm?.$type !== "StardewValley.Farm" || farm.name !== "Farm") return;
	const name = farmMapForLayout(whichFarm, farm.greenhouseMoved);
	return name === undefined ? undefined : rulesForMap(name);
}

export function farmMapContains(
	map: Pick<FarmMapRules, "width" | "height">,
	{ x, y }: { x: number; y: number },
) {
	return (
		Number.isInteger(x) &&
		Number.isInteger(y) &&
		x >= 0 &&
		y >= 0 &&
		x < map.width &&
		y < map.height
	);
}

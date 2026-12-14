import type { SaveDocument } from "../session/domain.ts";
import type { FarmMapRuleSources } from "./farm-map-rules.svelte.ts";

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

// The exporter composes relocated-greenhouse artwork for these four layouts.
const relocatedGreenhouseMaps = {
	Farm: "Farm_GreenhouseMoved",
	Farm_Mining: "Farm_Mining_GreenhouseMoved",
	Farm_Combat: "Farm_Combat_GreenhouseMoved",
	Farm_FourCorners: "Farm_FourCorners_GreenhouseMoved",
} as const;

type BaseFarmMap = (typeof vanillaFarmMaps)[keyof typeof vanillaFarmMaps];
export type FarmMap =
	| BaseFarmMap
	| (typeof relocatedGreenhouseMaps)[keyof typeof relocatedGreenhouseMaps];
const farmMapsByLayout: ReadonlyMap<string, BaseFarmMap> = new Map(
	Object.entries(vanillaFarmMaps),
);
const relocatedMapByBase: ReadonlyMap<string, FarmMap> = new Map(
	Object.entries(relocatedGreenhouseMaps),
);

/** Resolve the artwork and rules key using only the saved layout and greenhouse flag. */
export function farmMapForLayout(
	layout: string | undefined,
	greenhouseMoved?: boolean,
): FarmMap | undefined {
	const name = farmMapsByLayout.get((layout ?? "0").trim());
	if (name !== undefined && greenhouseMoved === true)
		return relocatedMapByBase.get(name) ?? name;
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

function unpackRules(source: FarmMapRuleSources[string]): FarmMapRules {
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
	return {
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
}

/** Share decoded masks between the viewport and commands for one export. */
export function indexFarmMapRules(catalog: FarmMapRuleSources) {
	const rulesByMap = new Map<string, FarmMapRules>();
	return function rulesForMap(name: string): FarmMapRules {
		const cached = rulesByMap.get(name);
		if (cached) return cached;
		const source = Object.hasOwn(catalog, name) ? catalog[name] : undefined;
		if (!source) throw new Error(`Missing map rules for ${name}.`);
		const rules = unpackRules(source);
		rulesByMap.set(name, rules);
		return rules;
	};
}

/** Select the rules key from the current farm record when a command is applied. */
export function farmMapForSavedFarm(
	document: SaveDocument,
	locationIndex: number,
) {
	const { locations, whichFarm } = document.SaveGame;
	const farm = locations?.[locationIndex];
	if (farm?.$type !== "StardewValley.Farm" || farm.name !== "Farm") return;
	return farmMapForLayout(whichFarm, farm.greenhouseMoved);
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

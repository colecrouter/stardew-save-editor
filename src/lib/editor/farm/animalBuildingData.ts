/** Catalog-only rules for animal homes and building tiers. Importing these does not load the item factory. */
import { ResourceRequest } from "$lib/shared/resource-request.ts";
import type buildings from "$resources/buildings";
import type { BuildingUpgradeData } from "$types/building-upgrade";

import type { BuildingReason } from "./building-reasons.ts";
import type { FarmAnimals } from "./farm-animals.ts";

export type BuildingInfo = (typeof buildings)[number] & BuildingUpgradeData;
// Preserve export order for tier traversal and index exact names for placement.
export const buildingDefinitions = new ResourceRequest(async () => {
	const { default: rows } = await import("$resources/buildings");
	return { rows, byName: new Map(rows.map((row) => [row.name, row])) };
});

/** Placement, housing and upgrade checks use the same synchronous building geometry. */
export function farmBuildingData(name: string) {
	return buildingDefinitions.required.byName.get(name);
}

/**
    Every tier of the building family `type` belongs to, from the first one
    built to the last upgrade (e.g. Coop, Big Coop, Deluxe Coop). Each tier
    names the one it upgrades (`BuildingToUpgrade` in Data/Buildings).
*/
export function upgradeTiers(type: string | undefined): BuildingInfo[] {
	const first = type === undefined ? undefined : farmBuildingData(type);
	if (!first) return [];
	let base: BuildingInfo = first;
	const tiers = [base];
	while (base.buildingToUpgrade != null && base.buildingToUpgrade !== "") {
		// Capture this tier before the next loop iteration changes the cursor.
		const predecessor: string = base.buildingToUpgrade;
		const previous: BuildingInfo | undefined =
			buildingDefinitions.required.rows.find(
				(building) => building.name === predecessor,
			);
		if (!previous || tiers.includes(previous)) break;
		tiers.unshift(previous);
		base = previous;
	}
	for (;;) {
		const top = tiers.at(-1);
		const next = buildingDefinitions.required.rows.find(
			(b) => b.buildingToUpgrade === top?.name,
		);
		if (!next || tiers.includes(next)) break;
		tiers.push(next);
	}
	return tiers;
}

export interface AnimalOption {
	type: string;
	/** Whether this tier of building can house it */
	allowed: boolean;
	/** Why not, when it can't */
	reason?: BuildingReason;
}

/**
    The animals that can live in a building (by `ValidOccupantTypes`, as
    `FarmAnimal.CanLiveIn` checks), and whether this tier is big enough for
    each one: Marnie only sells an animal for its `RequiredBuilding` or an
    upgrade of it. Animals with no required building need just the first tier.
*/
export function animalOptions(
	tiers: readonly BuildingInfo[],
	current: string | undefined,
	farmAnimals: FarmAnimals,
): AnimalOption[] {
	const tier = tiers.findIndex((t) => t.name === current);
	const houses = tiers[tier]?.validOccupantTypes ?? [];
	return Array.from(farmAnimals.values())
		.filter((animal) => houses.includes(animal.house))
		.map((animal) => {
			const required = animal.requiredBuilding ?? tiers[0]?.name;
			const index = tiers.findIndex((t) => t.name === required);
			return index !== -1 && index <= tier
				? { type: animal.name, allowed: true }
				: {
						type: animal.name,
						allowed: false,
						reason: { kind: "requires", target: required ?? "" },
					};
		});
}

/** "Duck", or "Duck 2", "Duck 3"... whichever isn't taken */
export function defaultAnimalName(type: string, taken: ReadonlySet<string>) {
	if (!taken.has(type)) return type;
	for (let n = 2; ; n++) if (!taken.has(`${type} ${n}`)) return `${type} ${n}`;
}

/**
    The conversation topic for buying an animal (AnimalHouse.adoptAnimal). It
    goes by the animal's display type, which in English is its name, except
    that white and brown chickens are both just "Chicken".
*/
export function purchasedAnimalTopic(type: string) {
	const displayType =
		type === "White Chicken" || type === "Brown Chicken" ? "Chicken" : type;
	return `purchasedAnimal_${displayType}`;
}

/** Why a family-tier transition cannot proceed. Outside residents count toward capacity. */
export function buildingTierBlocker(
	raw: {
		buildingType: string;
		daysOfConstructionLeft?: number;
		daysUntilUpgrade?: number;
	},
	target: BuildingInfo,
	residents: number,
): BuildingReason | undefined {
	const tiers = upgradeTiers(raw.buildingType);
	const from = tiers.findIndex((t) => t.name === raw.buildingType);
	const to = tiers.findIndex((t) => t.name === target.name);
	if (from === -1 || to === -1)
		return {
			kind: "transition",
			source: raw.buildingType,
			target: target.name,
		};
	if ((raw.daysOfConstructionLeft ?? 0) > 0)
		return { kind: "building", source: raw.buildingType };
	if ((raw.daysUntilUpgrade ?? 0) > 0)
		return { kind: "upgrading", source: raw.buildingType };
	const limit = target.maxOccupants;
	if (to < from && residents > limit)
		return { kind: "limit", residents, target: target.name, limit };
	return undefined;
}

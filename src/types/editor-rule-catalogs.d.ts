// Small synchronous catalogs have stable shape declarations so checks can
// resolve their interfaces without a local game export.
declare module "$resources/location-weather" {
	const rows: Readonly<
		Record<string, { readonly context: string; readonly type: string }>
	>;
	export default rows;
}

declare module "$resources/character-names" {
	const names: readonly string[];
	export default names;
}

declare module "$resources/progress-collections" {
	interface CollectionEntry {
		readonly id: string;
		readonly name: string;
	}
	const entries: {
		readonly shipping: readonly CollectionEntry[];
		readonly fish: readonly CollectionEntry[];
	};
	export default entries;
}

declare module "$resources/cookingrecipeoutputs" {
	const outputs: Readonly<Record<string, string>>;
	export default outputs;
}

declare module "$resources/craftingrecipeoutputs" {
	const outputs: Readonly<Record<string, string>>;
	export default outputs;
}

declare module "$resources/cookingrecipes" {
	const recipes: readonly string[];
	export default recipes;
}

declare module "$resources/craftingrecipes" {
	const recipes: readonly string[];
	export default recipes;
}

declare module "$resources/buildings" {
	import type { BuildingUpgradeData, Point } from "$types/building-upgrade";

	interface BuildingRules extends BuildingUpgradeData {
		readonly name: string;
		readonly footprint: Point;
		readonly maxOccupants: number;
		readonly hayCapacity: number;
		readonly allowsFlooringUnderneath: boolean;
		readonly additionalPlacementTiles?: readonly {
			readonly area: Point & {
				readonly Width: number;
				readonly Height: number;
			};
			readonly passable: boolean;
		}[];
	}
	const buildings: readonly BuildingRules[];
	export default buildings;
}

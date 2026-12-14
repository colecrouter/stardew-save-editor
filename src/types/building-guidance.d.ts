// English reference text and costs exported separately from building rules.
declare module "$resources/building-guidance" {
	interface BuildingGuidanceEntry {
		readonly name: string;
		readonly description?: string;
		readonly buildCost?: number;
		readonly buildMaterials: readonly {
			readonly item: string;
			readonly amount: number;
		}[];
	}

	const guidance: readonly BuildingGuidanceEntry[];
	export default guidance;
}

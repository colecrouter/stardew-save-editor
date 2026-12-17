// Describe the exporter output so checks can run before game resources exist.
declare module "$resources/qiquests" {
	interface ObjectiveTemplate {
		readonly type: string;
		readonly description: string;
		readonly maxCount: number;
		readonly acceptableContextTagSets: string;
		readonly dropBox?: string;
		readonly dropBoxGameLocation?: string;
		readonly dropBoxTileLocation?: string;
		readonly minimumCapacity?: number;
		readonly useShipmentValue?: boolean;
		readonly skullCave?: boolean;
	}

	interface QiOrderTemplate {
		readonly questKey: string;
		readonly name: string;
		readonly description: string;
		readonly nameToken: string;
		readonly descriptionToken: string;
		readonly duration: string;
		readonly durationDays: number;
		readonly specialRule: string;
		readonly objectives: readonly ObjectiveTemplate[];
		readonly rewardGems: number;
	}

	const templates: readonly QiOrderTemplate[];
	export default templates;
}

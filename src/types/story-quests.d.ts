// Match the quest exporter without requiring the extracted catalog for checks.
declare module "$resources/quests" {
	interface StoryQuestDefinition {
		readonly id: string;
		readonly type: string;
		readonly title: string;
		readonly description: string;
		readonly objective?: string;
		readonly conditions?: readonly string[];
		readonly nextQuests: readonly string[];
		readonly moneyReward: number;
		readonly rewardDescription?: string;
		readonly canBeCancelled: boolean;
	}

	const quests: readonly StoryQuestDefinition[];
	export default quests;
}

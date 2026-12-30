// Display-only exports omit every gameplay field used to create saved quests.
declare module "$resources/quest-text-fr" {
	const text: Readonly<
		Record<
			string,
			{
				readonly title: string;
				readonly description: string;
				readonly objective?: string;
				readonly rewardDescription?: string;
			}
		>
	>;
	export default text;
}
declare module "$resources/qi-text-fr" {
	const text: Readonly<
		Record<
			string,
			{
				readonly name: string;
				readonly description: string;
				readonly objectives: readonly string[];
			}
		>
	>;
	export default text;
}

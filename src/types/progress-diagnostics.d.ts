// Diagnostics use exported rules; saved collection writes use their own table.
declare module "$resources/progress" {
	const catalog: {
		readonly friends: readonly {
			readonly name: string;
			readonly points: number;
		}[];
		readonly monsters: readonly {
			readonly name: string;
			readonly targets: readonly string[];
			readonly count: number;
		}[];
		readonly achievements: readonly {
			readonly id: number;
			readonly name: string;
			readonly description: string;
			readonly hidden: boolean;
		}[];
	};
	export default catalog;
}

declare module "$resources/achievement-requirements" {
	const requirements: {
		readonly museumCount: number;
		readonly polyculture: readonly string[];
		readonly monoculture: readonly string[];
	};
	export default requirements;
}

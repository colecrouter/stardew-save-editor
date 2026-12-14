// Keep the lookup type available before the game data exporter has run.
declare module "$resources/gifttastes" {
	interface GeneratedGift {
		readonly name: string;
		readonly item: string;
		readonly items?: readonly string[];
	}
	interface GeneratedTastes {
		readonly loves: readonly GeneratedGift[];
		readonly universalLoves: readonly GeneratedGift[];
	}
	const tastes: Readonly<Record<string, GeneratedTastes>>;
	export default tastes;
}

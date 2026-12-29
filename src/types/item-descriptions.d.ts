// Check the resource contract even when the game extracted output is absent.
declare module "$resources/item-descriptions" {
	const descriptions: Readonly<Record<string, string>>;
	export default descriptions;
}

declare module "$resources/item-names-en" {
	const text: Readonly<Record<string, string>>;
	export default text;
}

declare module "$resources/item-names-fr" {
	const text: Readonly<Record<string, string>>;
	export default text;
}

declare module "$resources/item-descriptions-fr" {
	const text: Readonly<Record<string, string>>;
	export default text;
}

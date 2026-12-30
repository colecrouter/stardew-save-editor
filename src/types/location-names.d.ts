// Older pinned exports resolve to an empty object, keeping the same contract.
declare module "$resources/location-names-en" {
	const names: Readonly<Record<string, string>>;
	export default names;
}

declare module "$resources/location-names-fr" {
	const names: Readonly<Record<string, string>>;
	export default names;
}

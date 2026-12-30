// Each resource is optional for older exports. Lookups are keyed by the
// original numeric achievement ID or internal bundle name.
declare module "$resources/achievement-text-fr" {
	const text: Readonly<
		Record<string, { readonly name: string; readonly description: string }>
	>;
	export default text;
}
declare module "$resources/bundle-names-fr" {
	const names: Readonly<Record<string, string>>;
	export default names;
}

<script lang="ts">
	let { request }: { request: Promise<ReadonlyMap<string, string>> } = $props();

	// Exercise the compiler's native async expression on a changing resource.
	// The view only knows the lookup key, independent of the selected catalog.
	const catalog = $derived(await request);
</script>

<output>{catalog.get("Object\t388\tWood")}</output>

import { loadCatalog } from "./.wuchale/inventory.proxy.js";
import { featureRuntime } from "./runtime.svelte.ts";

export const { prepare, getRuntime, getRuntimeRx } =
	featureRuntime(loadCatalog);

import { loadCatalog } from "./.wuchale/appearance.proxy.js";
import { featureRuntime } from "./runtime.svelte.ts";

export const { prepare, getRuntime, getRuntimeRx } =
	featureRuntime(loadCatalog);

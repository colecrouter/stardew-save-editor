import { loadCatalog } from "./.wuchale/files.proxy.js";
import { featureRuntime } from "./runtime.svelte.ts";

export const { prepare, getRuntime, getRuntimeRx } =
	featureRuntime(loadCatalog);

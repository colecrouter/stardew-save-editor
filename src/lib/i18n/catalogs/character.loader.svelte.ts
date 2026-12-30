import { loadCatalog } from "./.wuchale/character.proxy.js";
import { featureRuntime } from "./runtime.svelte.ts";

export const { prepare, getRuntime, getRuntimeRx } =
	featureRuntime(loadCatalog);

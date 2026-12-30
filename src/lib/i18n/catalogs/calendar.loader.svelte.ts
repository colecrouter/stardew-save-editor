import { loadCatalog } from "./.wuchale/calendar.proxy.js";
import { featureRuntime } from "./runtime.svelte.ts";

export const { prepare, getRuntime, getRuntimeRx } =
	featureRuntime(loadCatalog);

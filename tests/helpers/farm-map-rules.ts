import { farmMapRulesResource } from "../../src/lib/editor/locations/farm-map-rules.svelte.ts";
import { farmMapForSavedFarm } from "../../src/lib/editor/locations/map-rules.ts";
import {
	applyResult,
	type ResolvedMutation,
	type SaveDocument,
} from "../../src/lib/editor/session/domain.ts";

export const rulesForMap = await farmMapRulesResource.promise;

export function rulesForSavedFarm(
	document: SaveDocument,
	locationIndex: number,
) {
	const name = farmMapForSavedFarm(document, locationIndex);
	return name === undefined ? undefined : rulesForMap(name);
}

/** Synchronous planner assertions supply masks; commands load them through Effect. */
export function applyWithFarmRules(
	document: SaveDocument,
	action: ResolvedMutation,
) {
	const map =
		"locationIndex" in action
			? rulesForSavedFarm(document, action.locationIndex)
			: undefined;
	return applyResult(document, action, undefined, map);
}

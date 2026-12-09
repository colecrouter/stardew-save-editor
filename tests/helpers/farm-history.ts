import { Effect } from "effect";

import type { FarmMapRules } from "../../src/lib/editor/locations/map-rules.ts";
import {
	prepareEffect,
	type SaveDocument,
} from "../../src/lib/editor/session/domain.ts";
import { makeHistorySession } from "../../src/lib/editor/session/history.ts";
import {
	coreOperations,
	EditorOperations,
} from "../../src/lib/editor/session/operations.ts";

// These cases use synthetic coordinates to isolate save-state rules. Only
// this fixture adapter supplies flat terrain. Production resolves the saved
// farm layout and never trusts map restrictions from the command payload.
const width = 110;
const ground = new Set(
	Array.from({ length: width * width }, (_, index) => index),
);
const empty = new Set<number>();
const flatFarm: FarmMapRules = {
	width,
	height: width,
	placement: ground,
	buildable: ground,
	diggable: ground,
	water: empty,
	noCrabPots: empty,
	noTrees: empty,
	noGrass: empty,
	noSprinklers: empty,
};

export function makeFarmHistory(
	document: SaveDocument,
	rules?: Partial<FarmMapRules>,
) {
	const map = { ...flatFarm, ...rules };
	return makeHistorySession(document).pipe(
		Effect.provideService(EditorOperations, {
			prepare: (state, action) =>
				action.type.startsWith("farm-")
					? prepareEffect(state, action, map)
					: coreOperations.prepare(state, action),
		}),
	);
}

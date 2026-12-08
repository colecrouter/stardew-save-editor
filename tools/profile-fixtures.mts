import { Effect } from "effect";

import {
	SaveCodec,
	SaveCodecLive,
} from "../src/lib/editor/files/save-service.ts";

// Generate the same deterministic workload for the Node and browser harnesses.
export function makeLargeProfileFixture(
	fixtureBytes: Uint8Array,
	extraChests = 250,
) {
	return Effect.runPromise(
		Effect.gen(function* () {
			// Use the editor's document model so the fixture exercises valid
			// dictionary entries, item records, and UTF-8 save serialization.
			const codec = yield* SaveCodec;
			const document = yield* codec.decode(fixtureBytes);
			const farm = document.SaveGame.locations?.find(
				(location) => location?.name === "Farm",
			);
			if (farm?.$type !== "StardewValley.Farm" || farm.objects === undefined)
				throw new Error("Fixture has no Farm object dictionary");

			// Fixed coordinates give the added chests unique keys. Give each
			// chest 36 Stone stacks with payloads to exercise mod-data handling.
			for (let chest = 0; chest < extraChests; chest++) {
				farm.objects.push({
					key: { X: 2000 + chest, Y: 2000 },
					value: {
						$type: "StardewValley.Objects.Chest",
						name: "Chest",
						items: Array.from({ length: 36 }, (_, slot) => ({
							$type: "StardewValley.Object" as const,
							itemId: "390",
							name: "Stone",
							stack: 20,
							quality: 0,
							bigCraftable: false,
							modData: [
								{ key: "fixture", value: "synthetic" },
								{ key: "slot", value: String(slot) },
								{ key: "payload", value: "x".repeat(256) },
							],
						})),
					},
				});
			}
			return yield* codec.encode(document);
		}).pipe(Effect.provide(SaveCodecLive)),
	);
}

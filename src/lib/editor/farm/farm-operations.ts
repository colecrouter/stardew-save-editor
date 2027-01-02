import { Effect, Result } from "effect";

import { farmers, type SaveDocument } from "../session/domain.ts";
import {
	recordAnnotatedOperation,
	withReviewMetadata,
} from "../session/transaction-annotations.ts";
import { TransactionDraft } from "../session/transaction-draft.ts";
import {
	decodeFarmSettingsChange,
	type FarmSettingsChange,
} from "./farm-settings.ts";

export { FarmSettingsInvalid } from "./farm-settings.ts";

/**
 * Committed display values use the schema's field types, except mine rewards:
 * imported modded modes must remain visible even though new edits use known modes.
 */
export interface FarmSettings extends Omit<
	Required<FarmSettingsChange>,
	"mineRewards"
> {
	mineRewards: string;
}
// Only capture the source facts. Captions and explanations depend on the
// active language, while unsupported values must not masquerade as map IDs.
export interface FarmView extends FarmSettings {
	creation: {
		layout: string | null | undefined;
		guarantee: boolean;
		separate: boolean;
		seed: string | undefined;
		legacy: boolean;
	};
}
/**
 * Project committed farm settings without modifying or normalizing the source.
 * Missing/custom values receive display defaults only; they remain preserved
 * unless the corresponding control is explicitly edited. Percentage rounding
 * removes floating-point display noise without changing the stored multiplier.
 */
export function readFarmSettings(document: SaveDocument): FarmView {
	const game = document.SaveGame;
	const multiplier = game.player?.difficultyModifier;
	return {
		name:
			typeof game.player?.farmName === "string" ? game.player?.farmName : "",
		profitPercent:
			typeof multiplier === "number" && Number.isFinite(multiplier)
				? Number((multiplier * 100).toPrecision(12))
				: 100,
		monsters: game.shouldSpawnMonsters === true,
		mineRewards:
			typeof game.shuffleMineChests === "string" &&
			game.shuffleMineChests !== undefined
				? game.shuffleMineChests
				: "Default",
		creation: {
			// Distinguish a missing layout from a malformed nonstring import.
			layout:
				game.whichFarm == null
					? undefined
					: typeof game.whichFarm === "string"
						? game.whichFarm
						: null,
			guarantee: (game.visitsUntilY1Guarantee ?? -1) >= 0,
			separate: game.player?.useSeparateWallets === true,
			seed: game.uniqueIDForThisGame?.toString(),
			legacy: game.useLegacyRandom === true,
		},
	};
}

/**
 * Stage requested farm controls through `model.commands.transact` as one reversible
 * step. Name and profit changes update every serialized farmer; monster spawning
 * and mine rewards update their global fields. Only changed fields are written.
 * Expected invalid requests fail with FarmSettingsInvalid before publication.
 */
export const setFarmSettings = Effect.fn("Farm.setSettings")(function* (
	request: Partial<FarmSettings>,
) {
	// Enforce the same rules used for control feedback at the write boundary.
	// Decode only requested changes so untouched imported custom values survive.
	const decoded = decodeFarmSettingsChange(request);
	if (Result.isFailure(decoded)) return yield* decoded.failure;
	const change = decoded.success;
	const keys = Object.keys(change);
	const transaction = yield* TransactionDraft;
	let changed = false;
	yield* transaction.mutate((state) => {
		const game = state.document.SaveGame;
		// Name and sale-price multiplier are mirrored on each serialized farmer. Keep
		// unclaimed cabin records and their opaque fields rather than rebuilding them.
		for (const farmer of farmers(state.document)) {
			if (change.name !== undefined && farmer.farmName !== change.name) {
				farmer.farmName = change.name;
				changed = true;
			}
			const player = farmer;
			if (
				change.profitPercent !== undefined &&
				player.difficultyModifier !== change.profitPercent / 100
			) {
				player.difficultyModifier = change.profitPercent / 100;
				changed = true;
			}
		}
		if (
			change.monsters !== undefined &&
			game.shouldSpawnMonsters !== change.monsters
		) {
			game.shouldSpawnMonsters = change.monsters;
			changed = true;
		}
		if (
			change.mineRewards !== undefined &&
			game.shuffleMineChests !== change.mineRewards
		) {
			game.shuffleMineChests = change.mineRewards;
			changed = true;
		}
	});
	// A no-op contributes neither patches nor misleading review annotations.
	if (!changed) return;
	const labels = [
		change.name !== undefined ? "farm name" : "",
		change.profitPercent !== undefined ? "profit margin" : "",
		change.monsters !== undefined ? "monster spawning" : "",
		change.mineRewards !== undefined ? "mine rewards" : "",
	].filter(Boolean);
	yield* recordAnnotatedOperation(Effect.void).pipe(
		withReviewMetadata({
			description: { kind: "farm-edit", change },
			label: `Update ${labels.join(", ")}`,
			emphasis: "standalone",
			tags: ["farm", ...keys.map((key) => `farm:${key}`)],
		}),
	);
});

import { Effect } from "effect";

import {
	decodeInventoryQualityBatch,
	InventoryEdits,
	type InventoryQualityBatch,
} from "../inventory/inventory-operations.ts";
import {
	recordAnnotatedOperation,
	withReviewMetadata,
} from "../session/transaction-annotations.ts";

export type StorageItemHandle = InventoryQualityBatch["items"][number];
/** One checked capability owns the batch; no item-by-item history/authority replay. */
export const setStorageQuality = Effect.fn("Storage.setQuality")(function* (
	items: readonly StorageItemHandle[],
	quality: number,
) {
	const request = yield* Effect.fromResult(
		decodeInventoryQualityBatch({ items, quality }),
	);
	const edits = yield* InventoryEdits;
	const result = yield* edits.setQualityBatch(request);
	if (result.changed > 0)
		yield* recordAnnotatedOperation(Effect.void).pipe(
			withReviewMetadata({
				description: {
					kind: "storage-quality",
					count: result.changed,
					quality,
				},
				label: `Set quality on ${result.changed} stored items`,
				tags: ["storage", "inventory:quality"],
			}),
		);
});

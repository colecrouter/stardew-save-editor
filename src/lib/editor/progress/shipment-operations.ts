import { Data, Effect, Result, Schema } from "effect";

import { type Farmer, farmers } from "../session/domain.ts";
import {
	recordAnnotatedOperation,
	withReviewMetadata,
} from "../session/transaction-annotations.ts";
import { TransactionDraft } from "../session/transaction-draft.ts";
import { collectionsCatalog as catalog } from "./collection-catalog.ts";

export class ShipmentInvalid extends Data.TaggedError("ShipmentInvalid")<{
	readonly issue:
		| "shippingCount"
		| "shippingItem"
		| "farmer"
		| "shippingUnreadable"
		| "shippingRecord";
	readonly message: string;
}> {}

// Collection credit follows key membership. Zero explicitly removes the key;
// writing a zero-valued entry would incorrectly retain completion credit.
const shipmentSchema = Schema.Struct({
	farmerId: Schema.String,
	itemId: Schema.String,
	count: Schema.Number.check(
		Schema.isInt(),
		Schema.isBetween({ minimum: 0, maximum: 2147483647 }),
	),
});
const decode = Schema.decodeUnknownResult(shipmentSchema, {
	onExcessProperty: "error",
});

// Project the same vanilla collection items the command accepts. Missing keys are valid
// starting points, while duplicate entries cannot identify a single target.
export function readShipments(farmer: Farmer) {
	const shipments = farmer.basicShipped;
	if (shipments === undefined) return [];
	return catalog.shipping.map((item) => {
		const entries = shipments.filter((entry) => entry.key === item.id);
		return {
			...item,
			count: entries[0]?.value ?? 0,
			recorded: entries.length > 0,
			ambiguous: entries.length > 1,
		};
	});
}

/** Keep every non-collection record visible without widening the command's
 * supported catalog. Preserve order and duplicates: this is inspection only. */
export function readOtherShipments(farmer: Farmer) {
	const collectionIds = new Set(catalog.shipping.map((item) => item.id));
	return (farmer.basicShipped ?? [])
		.filter((entry) => !collectionIds.has(entry.key))
		.map((entry) => ({ id: entry.key, count: entry.value }));
}

export const setShipment = Effect.fn("Shipments.setCount")(function* (
	input: typeof shipmentSchema.Type,
) {
	const decoded = decode({ ...input });
	if (Result.isFailure(decoded))
		return yield* new ShipmentInvalid({
			issue: "shippingCount",
			message: "Choose a valid shipment count.",
		});
	const { farmerId, itemId, count } = decoded.success;
	const item = catalog.shipping.find((candidate) => candidate.id === itemId);
	if (!item)
		return yield* new ShipmentInvalid({
			issue: "shippingItem",
			message: "Choose a supported shipping item.",
		});

	// Resolve the captured farmer against the queued document so a different
	// selected farmer or duplicated save ID cannot redirect the edit.
	const transaction = yield* TransactionDraft;
	const snapshot = yield* transaction.read;
	const matches = farmers(snapshot.state.document).filter(
		(farmer) => farmer.UniqueMultiplayerID?.toString() === farmerId,
	);
	const owner = matches[0];
	const shipments = owner?.basicShipped;
	if (matches.length !== 1 || (owner?.name?.trim() ?? "") === "")
		return yield* new ShipmentInvalid({
			issue: "farmer",
			message: "Choose a named farmer with an unambiguous saved identifier.",
		});
	if (shipments === undefined)
		return yield* new ShipmentInvalid({
			issue: "shippingUnreadable",
			message: "This farmer has no readable shipment collection.",
		});
	const entries = shipments.filter((entry) => entry.key === itemId);
	if (entries.length > 1)
		return yield* new ShipmentInvalid({
			issue: "shippingRecord",
			message: "This item has duplicate shipment records.",
		});

	// Preserve existing entry metadata and ordering by changing the count in
	// place. New item records go at the end of the same saved dictionary.
	const entry = entries[0];
	if (count === 0) {
		// Removal affects only this exact vanilla key, preserving unrelated entries.
		if (!entry) return;
		shipments.splice(shipments.indexOf(entry), 1);
	} else {
		if (entry?.value === count) return;
		if (entry) entry.value = count;
		else shipments.push({ key: itemId, value: count });
	}

	// Review and history receive one operation for the count. Awards and rewards
	// have their own save records and are outside this edit.
	yield* recordAnnotatedOperation(transaction.replace(snapshot)).pipe(
		withReviewMetadata({
			label: `Update ${item.name} shipped count`,
			description: {
				kind: "progress-edit",
				collection: "shipping",
				id: itemId,
				name: item.name,
			},
			emphasis: "standalone",
			tags: ["progress", "progress:shipping", `farmer:${farmerId}`],
		}),
	);
});

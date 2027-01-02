import { sessionFeedback } from "../../session/i18n/errors.svelte.ts";
import { FishingInvalid } from "../fishing-operations.ts";
import { ShipmentInvalid } from "../shipment-operations.ts";

const errors = $derived({
	fishingCount: "Choose a whole catch count between 0 and 2147483647.",
	fishingItem: "Choose a supported collection fish.",
	farmer: "Choose a named farmer with an unambiguous saved identifier.",
	fishingUnreadable: "This farmer has no readable fishing collection.",
	fishingRecord: "This fish has duplicate or unsupported catch records.",
	shippingCount: "Choose a valid shipment count.",
	shippingItem: "Choose a supported shipping item.",
	shippingUnreadable: "This farmer has no readable shipment collection.",
	shippingRecord: "This item has duplicate shipment records.",
});
export function collectionError(failure: { message: string }) {
	// Preserve diagnostic text from unrelated command failures.
	return failure instanceof FishingInvalid || failure instanceof ShipmentInvalid
		? errors[failure.issue]
		: sessionFeedback(failure);
}

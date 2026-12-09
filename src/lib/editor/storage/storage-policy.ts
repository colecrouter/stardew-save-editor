import type { T_StardewValley_Objects_Chest as Chest } from "../../../../generated/save-format/save.ts";
import { record } from "../session/plain-data.ts";
import { storageTypes } from "./storageTypes.ts";

export { storageTypes } from "./storageTypes.ts";
export interface StorageCapabilities {
	readonly source: "chest" | "fridge" | "machine" | "building";
	readonly typeId?: string | undefined;
	readonly miniShippingBin: boolean;
	readonly expansionReason?: string | undefined;
}
/** Wallet-specific slots are independent of the chest's ordinary items. */
export function hasSeparateWalletItems(chest: {
	separateWalletItems?: unknown;
}) {
	const wallets = chest.separateWalletItems;
	if (wallets == null) return false;
	// Treat an unrecognized saved wallet as protected instead of guessing
	// it is empty. Nested owned-state checks may encounter opaque records.
	return (
		!Array.isArray(wallets) ||
		wallets.some(
			(entry: unknown) =>
				!record(entry) ||
				!Array.isArray(entry["value"]) ||
				entry["value"].some((item: unknown) => item !== null),
		)
	);
}

export function storageCapabilities(
	chest: Chest,
	source: StorageCapabilities["source"] = "chest",
): StorageCapabilities {
	const placed =
		source === "chest" && chest.playerChest === true && chest.fridge !== true;
	const itemId = chest.itemId;
	const typeId =
		placed && storageTypes.some((type) => type.itemId === itemId)
			? itemId
			: undefined;
	const miniShippingBin = placed && itemId === "248";
	return {
		source,
		typeId,
		miniShippingBin,
		expansionReason:
			miniShippingBin && hasSeparateWalletItems(chest)
				? "This bin holds separate-wallet items that a Chest would not show."
				: undefined,
	};
}

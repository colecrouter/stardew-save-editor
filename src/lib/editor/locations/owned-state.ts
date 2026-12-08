import { record } from "../session/plain-data.ts";
import { hasSeparateWalletItems } from "../storage/storage-policy.ts";

/** Copy and discard both require nested state that belongs to the edited record. */
export function hasIndependentOwnedState(
	value: unknown,
	ownedChest?: object,
): boolean {
	if (Array.isArray(value))
		return value.every((entry) => hasIndependentOwnedState(entry, ownedChest));
	if (!record(value)) return true;
	if (
		value["$type"] === "$unknown" ||
		(Array.isArray(value["modData"]) && value["modData"].length > 0)
	)
		return false;
	if (value["$type"] === "StardewValley.Objects.Chest") {
		const shared = value["globalInventoryId"];
		const special = value["specialChestType"];
		// A caller may identify an exact, locally owned special chest. That
		// exception never grants ownership of wallet-specific slots.
		if (
			hasSeparateWalletItems({
				separateWalletItems: value["separateWalletItems"],
			}) ||
			(shared != null && shared !== "") ||
			(special != null &&
				special !== "" &&
				special !== "None" &&
				special !== "BigChest" &&
				value !== ownedChest)
		)
			return false;
	}
	return Object.values(value).every((entry) =>
		hasIndependentOwnedState(entry, ownedChest),
	);
}

import { record } from "../plain-data.ts";

/** Check nested saved state for records that need their existing owner or custom rules. */
export function hasIndependentCopyState(
	value: unknown,
	ownedChest?: object,
): boolean {
	if (Array.isArray(value))
		return value.every((entry) => hasIndependentCopyState(entry, ownedChest));
	if (!record(value)) return true;
	if (
		value["$type"] === "$unknown" ||
		(Array.isArray(value["modData"]) && value["modData"].length > 0)
	)
		return false;
	if (value["$type"] === "StardewValley.Objects.Chest") {
		const shared = value["globalInventoryId"];
		const special = value["specialChestType"];
		// A caller may identify an exact, locally owned special chest. Its
		// contents still go through the same recursive checks.
		if (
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
		hasIndependentCopyState(entry, ownedChest),
	);
}

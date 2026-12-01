import { record } from "../plain-data.ts";

/** Check nested saved state for records that need their existing owner or custom rules. */
export function hasIndependentCopyState(value: unknown): boolean {
	if (Array.isArray(value)) return value.every(hasIndependentCopyState);
	if (!record(value)) return true;
	if (
		value["$type"] === "$unknown" ||
		(Array.isArray(value["modData"]) && value["modData"].length > 0)
	)
		return false;
	if (value["$type"] === "StardewValley.Objects.Chest") {
		const shared = value["globalInventoryId"];
		const special = value["specialChestType"];
		if (
			(shared != null && shared !== "") ||
			(special != null &&
				special !== "" &&
				special !== "None" &&
				special !== "BigChest")
		)
			return false;
	}
	return Object.values(value).every(hasIndependentCopyState);
}

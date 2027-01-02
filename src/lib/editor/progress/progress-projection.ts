import { farmers, type SaveDocument } from "../session/domain.ts";
import { readFishing } from "./fishing-operations.ts";
import { readShipments } from "./shipment-operations.ts";

export function progressRecords(document: SaveDocument) {
	return farmers(document).flatMap((owner) => {
		// Only uniquely identified owners can be edited. Avoid comparing one
		// farmer's counts with a different farmer sharing a malformed save ID.
		const farmerId = owner.UniqueMultiplayerID;
		const farmer = owner.name;
		if (
			farmer == null ||
			farmer.trim() === "" ||
			farmerId === undefined ||
			farmers(document).filter(
				(other) => other.UniqueMultiplayerID === farmerId,
			).length !== 1
		)
			return [];
		return (["shipping", "fishing"] as const).flatMap((kind) => {
			const entries =
				kind === "shipping" ? readShipments(owner) : readFishing(owner);
			return entries
				.filter((row) => row.recorded)
				.map(({ id, name, count }) => ({
					// Imported zero counts still confer credit. Only project existing records
					// so clearing a zero-count record remains visible in the comparison.
					key: JSON.stringify([String(farmerId), kind, id]),
					subject: farmer,
					label: name,
					progress: { kind, id, name, farmer, count },
					fields: {
						count: {
							label: kind === "shipping" ? "Shipped" : "Caught",
							value: count,
						},
					},
				}));
		});
	});
}

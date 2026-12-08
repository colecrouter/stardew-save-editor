import { createPregnancyDomain } from "../family/pregnancy-domain.ts";
import {
	bindImmediateField,
	type DomainEditPort,
} from "../fields/field-binding.ts";
import type { ImmediateField } from "../fields/immediate-field.ts";
import type { ImmutableView } from "../session/immutable-view.ts";
import {
	POINTS_PER_HEART,
	type RelationshipFarmerView,
	setRelationship,
} from "./relationship-operations.ts";

/** Capture the farmer and villager keys before queued edits can outlive selection. */
export function createRelationshipDomain(
	view: ImmutableView<RelationshipFarmerView>,
	model: DomainEditPort,
) {
	return {
		...view,
		pregnancy: createPregnancyDomain(view.pregnancy, model),
		relationships: view.relationships.map((row) => {
			function field(
				kind: "points" | "gifts" | "hearts",
			): ImmediateField<number> {
				const key = `relationships:${JSON.stringify([view.farmerId, row.name, kind])}`;
				return bindImmediateField(
					model,
					{
						key,
						label: `${row.name} ${kind === "gifts" ? "gifts this week" : kind}`,
						value:
							kind === "points"
								? row.points
								: kind === "gifts"
									? row.gifts
									: row.hearts,
						available:
							row.supported && (kind !== "gifts" || row.giftsSupported),
						reason:
							row.reason ??
							(kind === "gifts" && !row.giftsSupported
								? "This saved gift count is unsupported."
								: undefined),
						constraints: {
							min: 0,
							max:
								kind === "points"
									? row.maxPoints
									: kind === "gifts"
										? 7
										: row.maxHearts,
							step: 1,
						},
					},
					(value: number) =>
						setRelationship({
							farmerId: view.farmerId,
							name: row.name,
							kind: kind === "gifts" ? "gifts" : "points",
							value: kind === "hearts" ? value * POINTS_PER_HEART : value,
						}),
				);
			}
			return {
				...row,
				// Membership changes are discrete transactions with one Undo entry.
				add: () =>
					model.commands.transact(
						setRelationship({
							farmerId: view.farmerId,
							name: row.name,
							kind: "add",
						}),
					),
				remove: () =>
					model.commands.transact(
						setRelationship({
							farmerId: view.farmerId,
							name: row.name,
							kind: "remove",
						}),
					),
				fields: {
					points: field("points"),
					hearts: field("hearts"),
					gifts: field("gifts"),
				},
			};
		}),
	};
}

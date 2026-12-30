import type { Resources } from "../../resources.svelte.ts";
import type {
	EntityReviewChange,
	FieldReviewChange,
	ReviewValue,
} from "../../review/review-contract.ts";
import {
	formatReviewValue,
	presentReviewChange,
	type ReviewRow,
} from "../../review/review-presentation.ts";
import type { CommunityRecord, CommunityReview } from "../community-review.ts";
import {
	bundleName,
	bundleQuality,
	goldPrice,
	reviewItemName,
	roomCaption,
} from "./labels.svelte.ts";

const labels = $derived({
	title: "Community Center and Joja",
	center: "Community Center",
	farm: "Farm",
	route: "Restoration route",
	joja: "Joja membership",
	none: /* @wc-context: No donations */ "None",
	yes: "Yes",
	no: "No",
	absent: "Not present",
	fields: {
		Route: "Route",
		"Movie Theater": "Movie Theater",
		Restored: "Restored",
		Completed: "Completed",
		"Donations needed": "Donations needed",
		Requirements: "Requirements",
		"Reward available": "Reward available",
		Donations: "Donations",
	},
});
export function communityTitle() {
	return labels.title;
}

// Format the entire operation so each language can place the project or
// bundle name where it belongs in the sentence.
export function communityHistory(
	{ target: detail }: CommunityReview,
	bundles: Awaited<Resources["bundleNames"]>,
) {
	const name = "name" in detail ? bundleName(detail.name, bundles) : "";
	const value = "value" in detail && detail.value;
	switch (detail.action) {
		case "requirements":
			return `Edit ${name} requirements`;
		case "membership":
			return value ? "Enable Joja membership" : "Disable Joja membership";
		case "theater":
			return value
				? "Build Joja Movie Theater"
				: "Reopen Joja Movie Theater project";
		case "room": {
			const room = roomCaption(detail.room).name;
			return value ? `Complete ${room} room` : `Reopen ${room} room`;
		}
		case "project": {
			const project = roomCaption(detail.room).project;
			return value
				? `Complete Joja ${project} project`
				: `Reopen Joja ${project} project`;
		}
		case "donation":
			return value ? `Donate to ${name}` : `Reopen donation in ${name}`;
		case "reward":
			return value
				? `Make reward available: ${name}`
				: `Mark reward collected: ${name}`;
		case "bundle":
			return value ? `Complete ${name} bundle` : `Reopen ${name} bundle`;
	}
}

function recordName(
	record: CommunityRecord,
	bundles: Readonly<Record<string, string>>,
) {
	switch (record.type) {
		case "route":
			return labels.route;
		case "room":
			return roomCaption(record.room).name;
		case "bundle":
			return bundleName(record.name, bundles);
	}
}

// Rebuild each side independently so a changed price, quality or item is
// visible even when a later edit has replaced the requirement entirely.
function fieldValue(
	items: Readonly<Record<string, string>>,
	record: CommunityRecord,
	field: string,
	value: ReviewValue,
) {
	if (typeof value === "boolean") return value ? labels.yes : labels.no;
	if (
		record.type === "route" &&
		field === /* @wc-ignore */ "Route" &&
		record.membership !== undefined
	)
		return record.membership ? labels.joja : labels.center;
	if (
		record.type === "bundle" &&
		(field === /* @wc-ignore */ "Requirements" ||
			field === /* @wc-ignore */ "Donations")
	) {
		const rows = record.requirements.filter(
			(item) => field === /* @wc-ignore */ "Requirements" || item.submitted,
		);
		if (rows.length === 0) return labels.none;
		return rows
			.map((item) => {
				if (item.currency) return goldPrice(item.quantity);
				const name = reviewItemName(items, item.itemId, item.objectName);
				return item.quality !== 0
					? `${item.quantity} × ${name} (${bundleQuality(item.quality)} or better)`
					: /* @wc-include */ `${item.quantity} × ${name}`;
			})
			.join(", ");
	}
	return formatReviewValue(value);
}
export function communityRow(
	change: FieldReviewChange | EntityReviewChange,
	bundles: Awaited<Resources["bundleNames"]>,
	items: Awaited<Resources["itemNames"]>,
): ReviewRow {
	const row = presentReviewChange(change);
	if (change._tag === /* @wc-ignore */ "FieldChanged") {
		const detail = change.community;
		if (!detail) return row;
		const { before, after, field } = detail;
		const fields: Record<string, string> = labels.fields;
		const caption = fields[field] ?? field;
		return {
			context: after.type === "bundle" ? labels.center : labels.farm,
			label: /* @wc-include */ `${recordName(after, bundles)} · ${caption}`,
			before: fieldValue(items, before, field, change.before),
			after: fieldValue(items, after, field, change.after),
		};
	}
	const record = change.community;
	if (!record) return row;
	return {
		...row,
		label: recordName(record, bundles),
		context: record.type === "bundle" ? labels.center : labels.farm,
		...(change._tag === /* @wc-ignore */ "EntityAdded"
			? { before: labels.absent }
			: { after: labels.absent }),
	};
}

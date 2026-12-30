import type { Resources } from "../../resources.svelte.ts";
import type {
	EntityReviewChange,
	FieldReviewChange,
} from "../../review/review-contract.ts";
import {
	presentReviewChange,
	type ReviewRow,
} from "../../review/review-presentation.ts";
import type { QiOrderTemplates } from "../qi-order-templates.ts";
import type { QiRecord, QiReview } from "../qi-review.ts";
import { qiDeadline, qiName, qiOffer } from "./qi.svelte.ts";

const labels = $derived({
	title: "Qi orders",
	farm: "Farm",
	absent: "Not present",
	yes: "Yes",
	no: "No",
	status: "Status",
	offered: /* @wc-context: Qi order */ "Offered",
	deadline: "Deadline",
	active: /* @wc-context: Qi order */ "Active",
	waiting: "Reward waiting",
	board: "Board offer",
	failed: /* @wc-context: Qi order */ "Failed",
	unsupported: /* @wc-context: Qi order */ "Unsupported",
});
export function qiTitle() {
	return labels.title;
}
export function qiHistory(
	detail: QiReview,
	text: Awaited<Resources["qiText"]>,
) {
	const name = qiName(detail.key, detail.name, text);
	switch (detail.action) {
		case "offer":
			return qiOffer(name);
		case "remove":
			return `Remove offer ${name}`;
		case "accept":
			return `Start ${name}`;
		case "cancel":
			return /* @wc-context: Cancel Qi order */ `Cancel ${name}`;
	}
}

// Use saved values from each side of the comparison, including a removed
// offer displaced by activating a different challenge on a full board.
function status(record: QiRecord) {
	switch (record.state) {
		case undefined:
			return labels.board;
		case /* @wc-ignore */ "InProgress":
			return labels.active;
		case /* @wc-ignore */ "Complete":
			return labels.waiting;
		case /* @wc-ignore */ "Failed":
			return labels.failed;
		case /* @wc-ignore */ "Unsupported":
			return labels.unsupported;
		default:
			return record.state;
	}
}
export function qiRow(
	change: FieldReviewChange | EntityReviewChange,
	text: Awaited<Resources["qiText"]>,
	templates?: QiOrderTemplates,
): ReviewRow {
	const comparison = change.qi;
	const record = comparison?.after ?? comparison?.before;
	if (!record || !comparison) return presentReviewChange(change, templates);
	const template = templates?.get(record.key);
	const name = template ? qiName(record.key, template.name, text) : record.name;
	const { field, before, after } = comparison;
	function value(row: QiRecord | undefined) {
		if (!row) return labels.absent;
		if (field === /* @wc-ignore */ "Deadline") return qiDeadline(row.dueDate);
		if (field === /* @wc-ignore */ "Offered")
			return row.offered ? labels.yes : labels.no;
		return status(row);
	}
	const caption =
		field === /* @wc-ignore */ "Deadline"
			? labels.deadline
			: field === /* @wc-ignore */ "Offered"
				? labels.offered
				: labels.status;
	return {
		label:
			field !== undefined ? /* @wc-include */ `${name} · ${caption}` : name,
		context: labels.farm,
		before: value(before),
		after: value(after),
	};
}

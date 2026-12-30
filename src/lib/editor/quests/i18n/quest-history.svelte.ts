import type { Resources } from "../../resources.svelte.ts";
import type {
	EntityReviewChange,
	FieldReviewChange,
	ReviewValue,
} from "../../review/review-contract.ts";
import {
	presentReviewChange,
	type ReviewRow,
} from "../../review/review-presentation.ts";
import type { QuestReview } from "../quest-review.ts";

const labels = $derived({
	title: "Quest journal",
	absent: /* @wc-context: Quest presence */ "Not present",
	present: /* @wc-context: Quest presence */ "Present",
	active: /* @wc-context: Quest status */ "Active",
	waiting: "Reward waiting",
	unnamed: "Unnamed farmer",
});
export function questTitle() {
	return labels.title;
}
export function questHistory(
	detail: QuestReview,
	{ journalName }: Awaited<Resources["questLabels"]>,
) {
	const name = journalName(detail);
	if (detail.action === "complete") return `Complete ${name}`;
	if (detail.action === "remove") return `Remove ${name}`;
	return `Update ${name}`;
}
export function questRow(
	change: FieldReviewChange | EntityReviewChange,
	{ journalName }: Awaited<Resources["questLabels"]>,
): ReviewRow {
	const quest = change.quest;
	if (!quest) return presentReviewChange(change);
	const title = journalName(quest);
	const context = quest.unnamed ? labels.unnamed : change.subject;
	// Whole journal entries appear or disappear independently of their fields.
	if (change._tag !== /* @wc-ignore */ "FieldChanged") {
		const added = change._tag === /* @wc-ignore */ "EntityAdded";
		return {
			label: title,
			context,
			before: added ? labels.absent : labels.present,
			after: added ? labels.present : labels.absent,
		};
	}
	const status = quest.field === /* @wc-ignore */ "Status";
	const label = status
		? `${title} · Status`
		: quest.field === /* @wc-ignore */ "Gold reward"
			? `${title} · Gold reward`
			: `${title} · Days left`;
	// Completion hides a timer, so its missing value must stay distinct from zero.
	function value(raw: ReviewValue) {
		if (raw === null) return "—";
		if (!status) return String(raw);
		return raw === /* @wc-ignore */ "Reward waiting"
			? labels.waiting
			: labels.active;
	}
	return {
		label,
		context,
		before: value(change.before),
		after: value(change.after),
	};
}

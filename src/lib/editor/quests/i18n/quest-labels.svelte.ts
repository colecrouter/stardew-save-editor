import { fromStore } from "svelte/store";

import { questSources, questText } from "../game-text.ts";
import type { QuestReference } from "../quest-data.ts";
import {
	QuestInvalid,
	type QuestIssue,
	type questIssues,
} from "../quest-operations.ts";

const issues = $derived({
	farmer: "Choose a farmer with an unambiguous saved identifier.",
	journal: "This farmer's journal is unsupported.",
	unsupported: "This quest uses an unsupported saved class.",
	ambiguous: "This quest has an ambiguous or unsupported saved identity.",
	stats: "This farmer's completion stats are unsupported.",
	mail: "This farmer's mail flags are unsupported.",
	advertised: "This quest's advertised reward cannot be updated safely.",
	depth: "The follow-up chain is too deep to complete safely.",
	follow: "This quest's follow-up list is unsupported.",
	constructed: "The team's constructed-building history is unsupported.",
	action: "Choose a valid journal action.",
	missing: "This quest is no longer available.",
	load: "Could not load quest follow-up definitions.",
	reward: "This quest's reward cannot be edited safely.",
	days: "Days left must be between 1 and 99 for an unfinished timed quest.",
} satisfies typeof questIssues);
export function questReason(issue: QuestIssue | undefined) {
	return issue === undefined ? undefined : issues[issue];
}
// Other command failures can share the same diagnostic. Leave those untouched.
export function questFeedback(error: { readonly message: string }) {
	if (!(error instanceof QuestInvalid)) return error.message;
	if (error.issue === "duplicateStat")
		return `The saved ${error.stat} stat is ambiguous.`;
	if (error.issue === "overflowStat")
		return `The saved ${error.stat} stat cannot be incremented safely.`;
	return issues[error.issue];
}

const missing = $derived({
	unknown: "Unknown quest",
	untitled: "Untitled quest",
});
export interface JournalTitle {
	readonly id: string | null | undefined;
	readonly title: string;
	readonly untitled: boolean;
	readonly unknown?: boolean;
}
// Compare source and translation in the same scope, even if only one
// of the two optional catalogs has arrived yet.
export function useQuestLabels() {
	return questLabels(questSources.use(), questText.use());
}
function questLabels(
	original: typeof questSources.app,
	localized: typeof questText.app,
) {
	const sources = fromStore(original);
	const translated = fromStore(localized);
	// A mod may replace just one field of a vanilla quest. Translate only
	// unchanged game text and keep generated objectives and custom names intact.
	function questCopy(
		id: string | null | undefined,
		field: "title" | "description" | "objective" | "rewardDescription",
		saved: string,
	) {
		if (
			id == null ||
			id === "" ||
			saved === "" ||
			sources.current[id]?.[field] !== saved
		)
			return saved;
		const text = translated.current[id]?.[field];
		return text === undefined || text === "" ? saved : text;
	}
	function journalName(row: JournalTitle) {
		if (row.untitled)
			return row.unknown === true ? missing.unknown : missing.untitled;
		return questCopy(row.id, "title", row.title);
	}
	function followUps(refs: readonly QuestReference[]) {
		return refs
			.map(({ id, title }) =>
				title === undefined ? `Quest #${id}` : questCopy(id, "title", title),
			)
			.join(", ");
	}

	return { questCopy, journalName, followUps };
}

export const { journalName } = questLabels(questSources.app, questText.app);

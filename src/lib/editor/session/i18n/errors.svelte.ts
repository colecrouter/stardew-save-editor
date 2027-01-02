import { type SessionIssue, SessionRejected } from "../mutation-error.ts";
import type { NoticeIssue } from "../notice-issues.ts";

// Any feature's command can be rejected by the session that runs it. Keep these
// messages in one place so every form describes the same rejection the same way.
const rejections = $derived({
	stale: "The save changed while editing. Reload the current value.",
	"history-limit": "This change is too large to undo, so it was not applied.",
	"item-moved": "This item is no longer in that inventory.",
	"other-session": "This edit belongs to another open save.",
	farmer: "Choose a farmer with an unambiguous saved identifier.",
} satisfies Record<SessionIssue, string>);

// Feature formatters handle their own failures first and end with this one.
// An unfamiliar failure keeps its original diagnostic, even when the wording
// happens to match a message above.
export function sessionFeedback(failure: { readonly message: string }) {
	return failure instanceof SessionRejected
		? rejections[failure.issue]
		: failure.message;
}

// The session raises these itself when no form can show the problem.
const notices = $derived({
	view: "The save view couldn’t be refreshed. Please reopen the save.",
	command: "The action couldn’t be completed. Please try again.",
} satisfies Record<NoticeIssue, string>);
export function noticeText(issue: NoticeIssue) {
	return notices[issue];
}

const drafts = $derived({
	stale: "The save or selection changed. Reload the current value.",
	defect: "The edit could not be completed. Please try again.",
});
// A draft can be refused in three ways. A stale submit never reaches the save.
// An expected rejection carries a typed failure for the feature to describe.
// Anything else was an unexpected defect, which has no failure to describe.
export function draftFeedback(
	draft: {
		readonly error: string;
		readonly failure: unknown;
		readonly stale: boolean;
	},
	describe: (failure: { readonly message: string }) => string,
) {
	if (draft.error === "") return "";
	if (draft.stale) return drafts.stale;
	return draft.failure instanceof Error
		? describe(draft.failure)
		: drafts.defect;
}

import { Data } from "effect";

/** Expected operation rejection, usable directly in Effect generators and pure planners. */
export class MutationError extends Data.TaggedError("MutationError")<{
	readonly message: string;
	readonly cause?: unknown;
}> {
	constructor(message: string, cause?: unknown) {
		// A message-string constructor preserves existing domain rejection call sites.
		super(cause === undefined ? { message } : { message, cause });
	}
}

// Shared session rejections can reach any feature's form, toast or dialog.
// Name only the ones a player can trigger and recover from. Internal invariant
// failures stay plain MutationErrors with their English diagnostic.
export type SessionIssue =
	| "stale"
	| "history-limit"
	| "item-moved"
	| "other-session"
	| "farmer";

/** A MutationError whose cause display code can describe in any language. */
export class SessionRejected extends MutationError {
	readonly issue: SessionIssue;
	constructor(issue: SessionIssue, message: string) {
		super(message);
		this.issue = issue;
	}
}

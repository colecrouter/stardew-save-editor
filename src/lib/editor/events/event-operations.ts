import { Data, Effect, Result, Schema } from "effect";

import { type Farmer, farmers, type SaveDocument } from "../session/domain.ts";
import {
	recordAnnotatedOperation,
	withReviewMetadata,
} from "../session/transaction-annotations.ts";
import { TransactionDraft } from "../session/transaction-draft.ts";
import { toEventId } from "./eventId.ts";

// The view and queued commands share stable issue keys. Keep diagnostic text
// available even when an operation runs outside the translated editor.
export const eventReasons = {
	farmer: "Choose a farmer with an unambiguous saved identifier.",
	list: "This farmer's saved event list is unsupported.",
	ambiguous:
		"This imported event ID is ambiguous or cannot be edited without changing its saved representation.",
	request: "Choose a valid event edit.",
	invalidId:
		"Use a plain, exact event ID without spaces, slashes, boolean literals or imprecise numbers.",
	exactId: "Choose the exact saved event ID to remove.",
} as const;
export type EventIssue = keyof typeof eventReasons;

/** Expected rejection of unsupported imported data or a stale event target. */
export class EventInvalid extends Data.TaggedError("EventInvalid")<{
	readonly message: string;
	readonly issue: EventIssue;
}> {}
function invalid(issue: EventIssue) {
	return new EventInvalid({ issue, message: eventReasons[issue] });
}
const changeSchema = Schema.Struct({
	farmerId: Schema.String,
	id: Schema.String,
	seen: Schema.Boolean,
});
export type EventChange = typeof changeSchema.Type;
const decode = Schema.decodeUnknownResult(changeSchema, {
	onExcessProperty: "error",
});
// Saved farmer IDs are Int64s; string conversion belongs to the UI boundary.
const farmerId = (value: Farmer["UniqueMultiplayerID"]) => value?.toString();
// Event IDs are decoded strings, including exact custom spellings. Nil slots
// remain unreadable membership entries and cannot become an editable identity.
const eventId = (value: string | null) => value ?? undefined;
// Decoded membership collections are arrays even when XML contains one entry.
function container(owner: Farmer) {
	const raw = owner.eventsSeen;
	return {
		supported: raw !== undefined,
		raw,
		entries: raw ?? [],
	};
}
// Optional presentation members may be omitted or explicitly unavailable.
// These transient projections do not encode presence of serialized save fields.
export interface EventSeenView {
	id: string;
	supported: boolean;
	issue: EventIssue | undefined;
}
export interface EventFarmerView {
	farmerId: string;
	name: string;
	supported: boolean;
	issue: EventIssue | undefined;
	seen: EventSeenView[];
	seenCount: number;
	unsupportedCount: number;
}
function project(owner: Farmer, unique: boolean): EventFarmerView {
	const data = container(owner);
	const ids = data.entries.map(eventId);
	// The game treats membership as a set. Show one row per readable identity,
	// but retain every imported occurrence in storage and disable ambiguous rows.
	const distinct = [
		...new Set(ids.filter((id): id is string => id !== undefined)),
	];
	const supported = unique && data.supported;
	return {
		farmerId: farmerId(owner.UniqueMultiplayerID) ?? "",
		name: owner.name ?? "Unnamed farmer",
		supported,
		issue: !unique ? "farmer" : !data.supported ? "list" : undefined,
		seen: distinct.map((id) => {
			const editable =
				supported &&
				toEventId(id) === id &&
				ids.filter((candidate) => candidate === id).length === 1;
			return {
				id,
				supported: editable,
				issue: editable ? undefined : "ambiguous",
			};
		}),
		seenCount: distinct.length,
		unsupportedCount: ids.filter((id) => id === undefined).length,
	};
}
/** Detached event IDs; merely opening the page never deduplicates or normalizes them. */
export function readEvents(document: SaveDocument): EventFarmerView[] {
	const all = farmers(document);
	return all.map((owner) => {
		const id = farmerId(owner.UniqueMultiplayerID);
		return project(
			owner,
			id !== undefined &&
				all.filter((other) => farmerId(other.UniqueMultiplayerID) === id)
					.length === 1,
		);
	});
}
/** Set one event's membership without simulating its rewards or undoing past rewards. */
export const setEventSeen = Effect.fn("Events.setSeen")(function* (
	input: EventChange,
) {
	// Only own request fields authorize writes; unexpected properties reject the
	// whole operation before it can obtain and publish a transaction draft.
	const decoded = decode({ ...input });
	if (Result.isFailure(decoded)) return yield* invalid("request");
	const request = decoded.success;
	const id = toEventId(request.id);
	if (id === undefined) return yield* invalid("invalidId");
	// Typed additions may drop leading zeros. Removals must address the exact
	// existing spelling, so a stale custom-ID command cannot delete another ID.
	if (!request.seen && id !== request.id) return yield* invalid("exactId");
	// Resolve the captured farmer against the current queued snapshot, rather
	// than a position or a view that may predate selection/document changes.
	const transaction = yield* TransactionDraft;
	const snapshot = yield* transaction.read;
	const matches = farmers(snapshot.state.document).filter(
		(owner) => farmerId(owner.UniqueMultiplayerID) === request.farmerId,
	);
	const owner = matches[0];
	if (matches.length !== 1 || !owner) return yield* invalid("farmer");
	const view = project(owner, true);
	if (!view.supported) return yield* invalid("list");
	const saved = view.seen.find((row) => row.id === id);
	if (saved && !saved.supported) return yield* invalid("ambiguous");
	// Repeating an already satisfied membership action is a true no-op: it
	// neither repairs imported shapes nor manufactures an Undo entry.
	if (request.seen === (saved !== undefined)) return;
	const data = container(owner);
	const entries = request.seen
		? [...data.entries, id]
		: data.entries.filter((value) => eventId(value) !== id);
	owner.eventsSeen = entries;

	yield* recordAnnotatedOperation(transaction.replace(snapshot)).pipe(
		withReviewMetadata({
			description: { kind: "event-edit", id, seen: request.seen },
			label: `Mark event ${id} as ${request.seen ? "seen" : "not seen"}`,
			emphasis: "standalone",
			tags: ["events", `farmer:${request.farmerId}`],
		}),
	);
});

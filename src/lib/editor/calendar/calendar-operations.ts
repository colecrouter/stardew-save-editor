import { Data, Effect, Schema } from "effect";

import {
	diff,
	type DomainValue,
	MutationError,
	type SessionState,
} from "../session/domain.ts";
import {
	recordAnnotatedOperation,
	withReviewMetadata,
} from "../session/transaction-annotations.ts";
import { TransactionDraft } from "../session/transaction-draft.ts";
import {
	type CalendarDocumentState,
	type CalendarEdit,
	initializeCalendarDocument,
	prepareCalendarDocument,
} from "./calendar-document.ts";
import { calendarDateSchema, type CalendarReview } from "./calendar-review.ts";
import { formatDate, weatherLabel } from "./calendar.ts";
import { CalendarDocumentError, type CalendarIssue } from "./calendarErrors.ts";

// Domain failures remain distinguishable through the generic history runner.
// Both keep the planner's issue so the panel can describe it in any language.
// Keep portable calendar arithmetic and planners independent of save commands.
export class CalendarStateInvalid extends Data.TaggedError(
	"CalendarStateInvalid",
)<{ readonly issue: CalendarIssue; readonly message: string }> {}
export class CalendarRuleViolation extends Data.TaggedError(
	"CalendarRuleViolation",
)<{
	readonly operation: CalendarEdit["type"];
	readonly issue: CalendarIssue;
	readonly message: string;
}> {}

const stateSchema = Schema.Struct({
	version: Schema.Literal(1),
	date: calendarDateSchema,
	daysPlayed: Schema.Finite,
	today: Schema.String,
	tomorrow: Schema.String,
	choices: Schema.Struct({
		today: Schema.optionalKey(Schema.String),
		tomorrow: Schema.optionalKey(Schema.String),
	}),
	loadedFlags: Schema.Struct({
		isRaining: Schema.Boolean,
		isSnowing: Schema.Boolean,
		isLightning: Schema.Boolean,
		isDebrisWeather: Schema.Boolean,
		isGreenRain: Schema.Boolean,
	}),
	targets: Schema.Array(
		Schema.Struct({
			key: Schema.String,
			id: Schema.String,
			fingerprint: Schema.String,
		}),
	),
	watering: Schema.Array(
		Schema.Union([
			Schema.Struct({
				id: Schema.String,
				context: Schema.String,
				kind: Schema.Literal("soil"),
				before: Schema.optionalKey(Schema.Finite),
			}),
			Schema.Struct({
				id: Schema.String,
				context: Schema.String,
				kind: Schema.Literal("bowl"),
				before: Schema.optionalKey(Schema.Boolean),
			}),
		]),
	),
});

// Preparation knows both the preservation document and its serializable calendar
// provenance. The named Effect reports validation failures while the pure
// planner handles calendar arithmetic independently of the runtime.
const prepareEdit = Effect.fn("Calendar.prepare")(function* (
	state: SessionState,
	action: CalendarEdit,
) {
	const game = state.document.SaveGame;
	const current = yield* Effect.try({
		try: () =>
			state.domainState && Object.hasOwn(state.domainState, "calendar")
				? state.domainState["calendar"]
				: initializeCalendarDocument(game),
		// Only deliberate planner rejections are expected failures. A TypeError or
		// cloning defect retains its original cause and stack.
		catch: (cause) => {
			if (!(cause instanceof CalendarDocumentError)) throw cause;
			return new CalendarStateInvalid({
				issue: cause.issue,
				message: cause.message,
			});
		},
	});
	if (!Schema.is(stateSchema)(current) || !Schema.is(Schema.Json)(current))
		return yield* new CalendarStateInvalid({
			issue: { code: "state" },
			message: "Calendar domain state is invalid",
		});
	const prepared = yield* Effect.try({
		try: () =>
			prepareCalendarDocument(
				game,
				// The validated schema exposes readonly collections; the planner
				// clones them before editing, so this boundary preserves the data.
				// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- The schema check above establishes the state; the planner clones its readonly collections before editing.
				current as CalendarDocumentState,
				action,
			),
		catch: (cause) => {
			if (!(cause instanceof CalendarDocumentError)) throw cause;
			return new CalendarRuleViolation({
				operation: action.type,
				issue: cause.issue,
				message: cause.message,
			});
		},
	});
	const document = {
		...state.document,
		SaveGame: prepared.game,
	};
	const changes = diff(state.document, document);
	if (
		changes.length === 0 &&
		JSON.stringify(prepared.state) === JSON.stringify(current)
	)
		return { state, description: undefined };
	const metadata: unknown = prepared.state;
	if (!Schema.is(Schema.Json)(metadata))
		return yield* new CalendarStateInvalid({
			issue: { code: "state" },
			message: "Calendar state requires plain JSON data",
		});
	// A receipt preserves the original command for technical consumers.
	// The journal needs the full resolved date rather than a partial change.
	const description: CalendarReview =
		action.type === "calendar-date"
			? { kind: action.type, date: { ...prepared.state.date } }
			: { kind: action.type, day: action.day, value: action.value };
	const label =
		action.type === "calendar-date"
			? `Set date to ${formatDate(prepared.state.date)}`
			: `Set ${action.day}'s weather to ${weatherLabel(action.value)}`;
	return {
		description,
		state: {
			...state,
			document,
			// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Schema.Json was checked above; this owned state has the same plain scalar/container representation.
			domainState: { ...state.domainState, calendar: metadata as DomainValue },
			history: [
				...state.history,
				{
					intent: structuredClone(action),
					label,
					// Legacy commands publish only this receipt. Carry the typed
					// values so their history entry can follow the language too.
					description,
					review: "standalone" as const,
					changes,
				},
			],
		},
	};
});

// Compatibility callers only consume the prepared state.
export const prepareCalendarState = (
	state: SessionState,
	action: CalendarEdit,
) => Effect.map(prepareEdit(state, action), (result) => result.state);

// Adapt typed calendar failures to MutationError for compatibility callers.
// Keep the original as the cause so its issue survives the conversion. The UI
// below uses typed failures directly, bypassing the central dispatcher.
export const prepareCalendarOperation = (
	state: SessionState,
	action: CalendarEdit,
): Effect.Effect<SessionState, MutationError> =>
	prepareCalendarState(state, action).pipe(
		Effect.mapError((error) => new MutationError(error.message, error)),
	);

const runCalendarEdit = Effect.fn("Calendar.stageEdit")(function* (
	action: CalendarEdit,
) {
	const transaction = yield* TransactionDraft;
	const snapshot = yield* transaction.read;
	const { state: prepared, description } = yield* prepareEdit(
		snapshot.state,
		action,
	);
	// A no-op child must not add a misleading review label to a different edit
	// in the same compound transaction. Domain-only provenance changes still count.
	if (!description) return;
	const receipt = prepared.history.at(-1);
	yield* recordAnnotatedOperation(
		transaction.replace({ ...snapshot, state: prepared }),
	).pipe(
		withReviewMetadata({
			description,
			label: receipt?.label ?? "Edit calendar",
			emphasis: "standalone",
			tags: ["calendar", action.type],
		}),
	);
});

/**
 * Stage a date change and its coordinated farmer/statistics/weather updates.
 * Execute through `model.commands.transact` to commit it with history; changing
 * the date does not simulate the intervening days.
 */
export const setCalendarDate = Effect.fn("Calendar.setDate")(function* (
	change: Extract<CalendarEdit, { type: "calendar-date" }>["change"],
) {
	yield* runCalendarEdit({ type: "calendar-date", change });
});
/**
 * Stage today's or tomorrow's weather, ordinary choices and watering provenance.
 * Execute through `model.commands.transact`; forced-weather rules still apply.
 */
export const setCalendarWeather = Effect.fn("Calendar.setWeather")(function* (
	day: "today" | "tomorrow",
	value: string,
) {
	yield* runCalendarEdit({ type: "calendar-weather", day, value });
});

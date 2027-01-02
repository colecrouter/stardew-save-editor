import { Data, Effect, Result, Schema } from "effect";

import type { T_StardewValley_WorldDate as WorldDate } from "../../../../generated/save-format/save.ts";
import { MAX_YEAR, SEASONS, totalDays } from "../calendar/calendar.ts";
import type { KnownFields } from "../session/domain.ts";
import {
	recordAnnotatedOperation,
	withReviewMetadata,
} from "../session/transaction-annotations.ts";
import { TransactionDraft } from "../session/transaction-draft.ts";
import { inspectPregnancy } from "./pregnancy-data.ts";

/** An unsupported marriage or malformed date is an expected edit rejection. */
export class PregnancyInvalid extends Data.TaggedError("PregnancyInvalid")<{
	readonly message: string;
	readonly problem:
		| "request"
		| "marriage"
		| "farmer"
		| "date"
		| "changed"
		| "year";
}> {}
const changeSchema = Schema.Struct({
	farmerId: Schema.String,
	targetKey: Schema.String,
	expecting: Schema.Boolean,
	days: Schema.optionalKey(
		Schema.Number.check(
			Schema.isInt(),
			Schema.isBetween({ minimum: 1, maximum: 112 * MAX_YEAR }),
		),
	),
});
export type PregnancyChange = typeof changeSchema.Type;
const decode = Schema.decodeUnknownResult(changeSchema, {
	onExcessProperty: "error",
});

/** Directly set a saved due date; this deliberately bypasses the random question.
 * Eligibility is explanatory, not an implicit requirement to simulate gameplay. */
export const setPregnancy = Effect.fn("Relationships.setPregnancy")(function* (
	input: unknown,
) {
	const decoded = decode(
		input !== null && typeof input === "object" ? { ...input } : input,
	);
	if (Result.isFailure(decoded))
		return yield* new PregnancyInvalid({
			problem: "request",
			message:
				"Choose a valid pregnancy change and a positive whole number of days.",
		});
	const request = decoded.success;
	const draft = yield* TransactionDraft;
	const snapshot = yield* draft.read;
	const { view, saved, today } = inspectPregnancy(
		snapshot.state.document,
		request.farmerId,
	);
	if (
		!view.supported ||
		!saved ||
		!today ||
		view.targetKey !== request.targetKey
	)
		return yield* new PregnancyInvalid({
			problem: view.problem ?? "changed",
			message:
				view.reason ??
				"The saved marriage changed. Choose the current couple again.",
		});
	if (!request.expecting) {
		if (!view.expecting) return;
		// Removing only the due date leaves the marriage and every unrelated
		// friendship member intact; Undo restores the original saved representation.
		delete saved.NextBirthingDate;
	} else {
		const days = request.days ?? 14;
		const absolute = totalDays(today) + days;
		const year = Math.floor(absolute / 112) + 1;
		const season = SEASONS[Math.floor((absolute % 112) / 28)];
		if (year > MAX_YEAR || !(season !== undefined))
			return yield* new PregnancyInvalid({
				problem: "year",
				message: `The due date must remain within year ${MAX_YEAR}.`,
			});
		if (view.expecting && view.daysUntilBirth === days) return;
		// XML stores a WorldDate with PascalCase fields. Keep any opaque members
		// on an existing date while changing only its three calendar coordinates.
		const existing = saved.NextBirthingDate;
		const due = {
			...(existing !== null &&
			typeof existing === "object" &&
			!Array.isArray(existing)
				? existing
				: {}),
			Year: year,
			Season: season,
			DayOfMonth: (absolute % 28) + 1,
		} satisfies KnownFields<WorldDate>;
		// Assigning the date creates the value; the codec owns any xsi:nil transition.
		saved.NextBirthingDate = due;
	}
	yield* recordAnnotatedOperation(draft.replace(snapshot)).pipe(
		withReviewMetadata({
			description: {
				kind: "pregnancy-edit",
				villager: view.kind === "villager",
				...(view.spouse === undefined ? {} : { spouse: view.spouse }),
				expecting: request.expecting,
			},
			label: request.expecting
				? `Set ${view.spouse ?? "Other farmer"} baby due date`
				: `End pregnancy with ${view.spouse ?? "Other farmer"}`,
			emphasis: "standalone",
			tags: [
				"relationships",
				"relationships:pregnancy",
				`farmer:${request.farmerId}`,
			],
		}),
	);
});

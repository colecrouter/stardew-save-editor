import { Effect, Result } from "effect";
import { get } from "svelte/store";
import { expect, it, vi } from "vitest";

import {
	setCalendarDate,
	setCalendarWeather,
} from "../../src/lib/editor/calendar/calendar-operations.ts";
import { calendarFarmFixture } from "../helpers/fixtures/farm.ts";
import { openTestEditor } from "../helpers/open-editor.ts";

it("command results retain expected errors without reporting defects", async () => {
	const report = vi.spyOn(console, "error").mockImplementation(() => {});
	const opened = await openTestEditor(calendarFarmFixture());
	try {
		const before = await opened.model.snapshot();
		const result = await opened.model.commands.transact(
			setCalendarWeather("today", "invalid"),
		);
		expect(result && Result.isFailure(result) && result.failure).toMatchObject({
			_tag: "CalendarRuleViolation",
			// The fixture opens on a season's first day, which is always sunny.
			// Display code translates this issue, never the English message.
			issue: { code: "forced", weather: "Sun" },
		});
		expect(await opened.model.snapshot()).toEqual(before);
		expect(report).not.toHaveBeenCalled();
	} finally {
		await opened.close();
		report.mockRestore();
	}
});

it("a defect after staged writes reports once, clears pending and preserves redo; later edits work", async () => {
	const report = vi.spyOn(console, "error").mockImplementation(() => {});
	const opened = await openTestEditor(calendarFarmFixture());
	try {
		await opened.model.commands.transact(setCalendarDate({ year: 3 }));
		await opened.model.commands.undo();
		const before = await opened.model.snapshot();
		const result = await opened.model.commands.transact(
			Effect.gen(function* () {
				yield* setCalendarDate({ year: 4 });
				return yield* Effect.die(new TypeError("test defect"));
			}),
		);
		expect(result).toBeNull();
		expect(await opened.model.snapshot()).toEqual(before);
		expect(report).toHaveBeenCalledTimes(1);
		expect(report.mock.calls[0]?.[1]).toContain("TypeError: test defect");
		const bindings = opened.model.atomBindings;
		expect(bindings.registry.get(bindings.pending)).toBe(0);
		expect(bindings.registry.get(bindings.notice)[0]?.message).toContain(
			"couldn’t be completed",
		);
		const next = await opened.model.commands.redo();
		expect(next && Result.isSuccess(next)).toBe(true);
		expect(get(opened.model.view)?.calendar.date.year).toBe(3);
	} finally {
		await opened.close();
		report.mockRestore();
	}
});

it("closing a session cancels running and queued UI commands without toasts or rejections", async () => {
	const report = vi.spyOn(console, "error").mockImplementation(() => {});
	const opened = await openTestEditor(calendarFarmFixture());
	try {
		// Closing must interrupt a running transaction, not merely reject work
		// that has not started. Signal entry from inside the transaction itself.
		const started = Promise.withResolvers<void>();
		const finished = vi.fn<() => void>();
		const pending = opened.model.commands.transact(
			Effect.sync(() => started.resolve()).pipe(
				Effect.andThen(Effect.never),
				Effect.ensuring(Effect.sync(finished)),
			),
		);
		await started.promise;
		// The second transaction must remain queued behind the blocked first one,
		// and closing must discard it without ever executing its program.
		const queuedStarted = vi.fn<() => void>();
		const queued = opened.model.commands.transact(
			Effect.sync(queuedStarted).pipe(
				Effect.andThen(setCalendarDate({ year: 5 })),
			),
		);
		expect(finished).not.toHaveBeenCalled();
		expect(queuedStarted).not.toHaveBeenCalled();
		await opened.close();
		expect(await pending).toBeNull();
		expect(await queued).toBeNull();
		expect(finished).toHaveBeenCalledOnce();
		expect(queuedStarted).not.toHaveBeenCalled();
		expect(await opened.model.commands.undo()).toBeNull();
		expect(report).not.toHaveBeenCalled();
	} finally {
		await opened.close();
		report.mockRestore();
	}
});

it("legacy calendar commands keep typed values for translated history", async () => {
	const opened = await openTestEditor(calendarFarmFixture());
	try {
		await opened.model.commands.execute([
			{ type: "calendar-date", change: { year: 3 } },
		]);
		const entry = (await opened.model.snapshot()).entries.at(-1);
		expect(entry?.annotations).toMatchObject([
			{ description: { kind: "calendar-date", date: { year: 3 } } },
		]);
	} finally {
		await opened.close();
	}
});

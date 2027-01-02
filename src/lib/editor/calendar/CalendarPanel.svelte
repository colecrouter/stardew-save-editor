<script lang="ts">
	import { Result } from "effect";
	import { useAtomValue } from "effect-atom-svelte";
	import { untrack } from "svelte";

	import WeatherIcon from "../../ui/art/WeatherIcon.svelte";
	import StudyAlert from "../../ui/kit/StudyAlert.svelte";
	import StudyButton from "../../ui/kit/StudyButton.svelte";
	import { createRuneDraft } from "../fields/field.svelte.ts";
	import type { EditorModel } from "../session/editor-model.ts";
	import { draftFeedback } from "../session/i18n/errors.svelte.ts";
	import { trackPanelDraft } from "../session/panel-context.ts";
	import { calendarEventsForMonth } from "./calendar-events.ts";
	import { setCalendarWeather } from "./calendar-operations.ts";
	import { type GameDate, nextDay, SEASONS } from "./calendar.ts";
	import CalendarMonth from "./CalendarMonth.svelte";
	import {
		calendarNote,
		eventLabel,
		formatDate,
		seasonName,
		weatherName,
		weatherReason,
	} from "./i18n/calendar.svelte.ts";
	import { calendarFeedback } from "./i18n/errors.svelte.ts";

	interface Props {
		model: EditorModel;
		draft?: ReturnType<typeof createRuneDraft<GameDate>>;
	}
	let { model, draft: workspaceDraft }: Props = $props();
	// Routed Calendar owns its unapplied form. Standalone workspaces can supply
	// their existing controller to coordinate the export toolbar.
	const draft =
		untrack(() => workspaceDraft) ?? createRuneDraft(() => model.dateField);
	trackPanelDraft(() => draft.current.dirty, true);

	// Hooks subscribe through the nearest file provider. Keep the accessor object:
	// destructuring .current would capture a stale non-reactive value.
	const view = useAtomValue(() => model.atomBindings.view);
	const pending = useAtomValue(() => model.atomBindings.pending);
	const weatherDays = ["today", "tomorrow"] as const;
	// This JSON text is owned by the date draft, not the save. Preserve partially
	// entered strings; validation and conversion happen only when Apply is submitted.
	const parts = $derived(
		JSON.parse(draft.current.text) as {
			year: string;
			season: string;
			day: string;
		},
	);
	// Invalid partial year input remains owned by the draft. Only a readable month
	// can produce seed-dependent events; never silently invent a fallback year.
	const month = $derived({
		year: Number(parts.year),
		season:
			SEASONS.find((season) => season === parts.season) ??
			view.current?.calendar.date.season ??
			SEASONS[0],
		day: Number(parts.day),
	});
	const readableMonth = $derived(
		/^\d+$/.test(parts.year) &&
			Number.isSafeInteger(month.year) &&
			month.year >= 1 &&
			month.year <= 9999,
	);
	// Keep the domain event order and localize both grid and detail labels together.
	const occasions = $derived(
		view.current && readableMonth
			? calendarEventsForMonth(month, view.current.calendarEventContext).map(
					(event) => ({
						...event,
						label: eventLabel(
							event,
							view.current?.calendarEventContext.desertAccessible,
						),
					}),
				)
			: [],
	);

	// Keep the rejection itself so a language change can describe it again.
	let failure = $state.raw<{ readonly message: string }>();
	const error = $derived(failure ? calendarFeedback(failure) : "");
	const edit = (part: "year" | "season" | "day", value: string) =>
		draft.input(JSON.stringify({ ...parts, [part]: value }));
	// Weather is an immediate explicit command, unlike the staged date form.
	// Capture the displayed revision so an intervening commit cannot be overwritten.
	async function weather(
		day: "today" | "tomorrow",
		element: HTMLSelectElement,
	) {
		const value = element.value;
		failure = undefined;
		const result = await model.commands.transact(
			setCalendarWeather(day, value),
			view.current?.revision,
		);
		if (!result || Result.isFailure(result)) {
			if (result) failure = result.failure;
			// Native selection precedes the command. A refused edit publishes no view,
			// so restore the latest committed value explicitly rather than leaving a lie.
			element.value = view.current?.calendar[day] ?? value;
		}
	}
</script>

{#if view.current}
	<header>
		<h1 class="study-display-font">Date and weather</h1>
		<p>Current save: {formatDate(view.current.calendar.date)}</p>
	</header>
	<div class="calendar-layout">
		<section
			class="date-panel"
			aria-label="Farm date"
		>
			<h2>Farm date</h2>
			<form
				onsubmit={(event) => {
					event.preventDefault();
					// Capture the staged date before the draft resets. Only announce
					// a successful Apply, in the language active when it completes.
					const date = month;
					void draft.submit().then((committed) => {
						if (committed === true)
							model.showNotice(
								`Farm date set to ${formatDate(date)}.`,
								"success",
							);
					});
				}}
			>
				<div class="date-fields">
					<label>
						<span>Year</span>
						<input
							type="number"
							min="1"
							max="9999"
							step="1"
							required
							bind:value={
								() => (parts.year === "" ? undefined : Number(parts.year)),
								(value) =>
									edit("year", value === undefined ? "" : String(value))
							}
							disabled={pending.current > 0}
							aria-describedby="date-feedback"
						/>
					</label>
					<label>
						<span>Season</span>
						<select
							bind:value={() => parts.season, (value) => edit("season", value)}
							disabled={pending.current > 0}
							aria-describedby="date-feedback"
						>
							{#each SEASONS as season (season)}
								<option value={season}>
									{seasonName(season)}
								</option>
							{/each}
						</select>
					</label>
				</div>
				<CalendarMonth
					yearLabel={readableMonth ? parts.year : "—"}
					eventsAvailable={readableMonth}
					date={month}
					saved={view.current.calendar.date}
					events={occasions}
					disabled={pending.current > 0}
					select={(day) => edit("day", String(day))}
				/>

				{#if !readableMonth}
					<StudyAlert
						title="Enter a year to show calendar events"
						tone="warning"
					>
						<p>The date draft is kept while you finish entering the year.</p>
					</StudyAlert>
				{/if}

				{#each view.current.calendarEventContext.notes as note (note)}
					<p class="event-note">{calendarNote(note)}</p>
				{/each}

				<div class="actions">
					<StudyButton
						intent="constructive"
						variant="filled"
						type="submit"
						disabled={!draft.current.dirty ||
							draft.current.conflict ||
							pending.current > 0}
					>
						Apply date
					</StudyButton>
					<StudyButton
						type="button"
						onclick={draft.reload}
						disabled={pending.current > 0 ||
							(!draft.current.dirty && !draft.current.conflict)}
					>
						Reload current date
					</StudyButton>
				</div>
				<p
					id="date-feedback"
					role="status"
				>
					{#if draft.current.error}
						{draftFeedback(draft.current, calendarFeedback)}
					{:else if draft.current.conflict}
						The save changed. Your date draft is kept; reload the current date
						before applying.{:else if draft.current.pending}
						Applying date…{:else if draft.current.dirty}
						Unapplied date draft.{:else}
						Date matches the save.{/if}
				</p>
			</form>
		</section>
		<section
			class="weather-panel"
			aria-label="Weather"
		>
			<h2>Weather</h2>
			{#each weatherDays as day (day)}
				{const options = $derived(
					day === "today"
						? view.current.todayOptions
						: view.current.tomorrowOptions,
				)}
				{const current = $derived(view.current.calendar[day])}
				{const reason = $derived(
					day === "today"
						? view.current.todayReason
						: view.current.tomorrowReason,
				)}
				<label>
					<span class="weather-day">
						{day === "today" ? "Today" : "Tomorrow"}
					</span>
					<span class="weather-picture">
						<WeatherIcon
							weather={current}
							season={(day === "today"
								? view.current.calendar.date
								: nextDay(view.current.calendar.date)
							).season}
						/>
					</span>
					<select
						value={current}
						disabled={pending.current > 0 ||
							options.every(
								(option) => !option.allowed || option.id === current,
							)}
						onchange={(event) => void weather(day, event.currentTarget)}
					>
						{#each options as option (option.id)}
							<option
								value={option.id}
								disabled={!option.allowed}
							>
								{weatherName(option.id)}
							</option>
						{/each}
					</select>
				</label>
				{#if reason}
					<small>
						{weatherReason(
							reason,
							day === "today"
								? view.current.calendar.date
								: nextDay(view.current.calendar.date),
						)}
					</small>
				{/if}
			{/each}
		</section>
	</div>
	{#if error}
		<StudyAlert
			title="Weather could not be changed"
			tone="danger"
			live="assertive"
		>
			<p>{error}</p>
		</StudyAlert>
	{/if}
	<StudyAlert
		title="Changing the date"
		landmark
	>
		<p>
			Apply date to update the farm and player date records and the host’s
			days-played statistic, whether moving forward or backward. The new date
			determines festival and forecast rules, including the next season’s rules
			on its first day.
		</p>

		<p>
			If today’s weather changes to rain, the editor updates watering in
			recognized outdoor locations for that weather context. Crops retain their
			growth stage, and quest, animal, and construction timers keep their saved
			values. Tomorrow’s weather changes the forecast.
		</p>
	</StudyAlert>
{/if}

<style>
	header {
		border-bottom: 2px solid #ba8c52;
		/* The date already supplies a bottom margin before the rule. */
		margin-bottom: 12px;
	}
	h1,
	h2,
	p {
		margin: 0 0 10px;
	}
	h1 {
		font-size: 32px;
	}
	h2 {
		font-size: 25px;
	}
	.calendar-layout {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 240px;
		gap: 16px;
		max-width: 1120px;
	}
	section {
		padding: 14px;
		min-width: 0;
	}
	label {
		display: flex;
		flex-direction: column;
		gap: 5px;
		min-width: 0;
	}
	input,
	select {
		min-height: 40px;
		min-width: 0;
		width: 100%;
		font: inherit;
		background: #fff0d9;
		color: #351b0e;
		border: 2px solid #b59466;
		padding: 4px 8px;
	}
	.date-fields {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 12px;
	}
	.actions {
		display: flex;
		gap: 8px;
		flex-wrap: wrap;
	}
	.weather-picture {
		display: grid;
		place-items: center;
		min-height: 44px;
	}
	/* The icon belongs to its weather selector, rather than a separate preview
	   panel. Preserve a full-width caption and a native 44px control below it. */
	.weather-panel label {
		display: grid;
		grid-template-columns: 39px minmax(0, 1fr);
		align-items: center;
		gap: 6px 10px;
		margin-top: 16px;
	}
	.weather-day {
		grid-column: 1 / -1;
	}
	small {
		display: block;
		font-size: 17px;
		margin-top: 5px;
	}
	.event-note {
		color: #694621;
		font-size: 17px;
		margin-block: 12px;
	}
	.date-panel {
		padding: 0;
	}
	.date-fields {
		margin-bottom: 16px;
	}
	.weather-panel {
		background: #f3cf96;
		border: 2px solid #b98b52;
		align-self: start;
		padding: 16px;
	}
	.weather-panel select {
		min-height: 44px;
	}
	@media (max-width: 1050px) {
		.calendar-layout {
			grid-template-columns: minmax(0, 1fr);
		}
		.weather-panel {
			display: grid;
			grid-template-columns: 1fr 1fr;
			gap: 12px;
		}
		.weather-panel h2,
		.weather-panel small {
			grid-column: 1/-1;
		}
		.date-fields {
			gap: 8px;
		}
	}
	@media (max-width: 600px) {
		.weather-panel {
			grid-template-columns: minmax(0, 1fr);
			gap: 0;
		}
	}
</style>

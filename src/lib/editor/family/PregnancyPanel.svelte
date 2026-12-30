<script lang="ts">
	import { formatDate } from "../calendar/i18n/calendar.svelte.ts";
	import CheckboxField from "../fields/CheckboxField.svelte";
	import NumberField from "../fields/NumberField.svelte";
	import { spouseName } from "./i18n/pregnancy-history.svelte.ts";
	import {
		pregnancyError,
		pregnancyReason,
		requirementStatus,
		requirementText,
	} from "./i18n/pregnancy.svelte.ts";
	import type { PregnancyDomain } from "./pregnancy-domain.ts";

	interface Props {
		pregnancy: PregnancyDomain;
	}
	let { pregnancy }: Props = $props();

	// Preserve field keys and command callbacks when the locale changes.
	const reason = $derived(
		pregnancy.problem ? pregnancyReason(pregnancy.problem) : undefined,
	);
	const due = $derived(pregnancy.due ? formatDate(pregnancy.due) : undefined);
</script>

<!-- Keep ordinary relationship browsing compact. The spouse row owns this
     disclosure; player marriages use the same summary above the villager list.
     Opening it only reveals controls and never edits the save or implies RNG. -->
{#if pregnancy.kind !== "none"}
	<details
		class="pregnancy"
		aria-label="Family planning"
	>
		<summary>
			<span>
				{pregnancy.kind === "player"
					? `${spouseName(pregnancy.spouse, false)} · Family planning`
					: "Family planning"}
			</span>
			<span class="status">
				{pregnancy.expecting
					? due
						? `Due ${due}`
						: "Expecting a baby"
					: "Not expecting a baby"}
			</span>
		</summary>

		<div class="content">
			<p class="explanation">
				Set a due date directly to skip the overnight baby question. This edits
				the saved pregnancy; it does not create a child immediately.
			</p>

			<div class="controls">
				<CheckboxField
					field={{
						...pregnancy.expectingField,
						label: "Expecting a baby",
						reason,
						formatError: pregnancyError,
					}}
				/>

				<!-- Reserve the due-date controls while off. The domain disables the
				     field, so toggling pregnancy does not shift the surrounding layout. -->
				<NumberField
					field={{
						...pregnancy.daysField,
						label: "Days until birth",
						reason,
						formatError: pregnancyError,
					}}
				/>
				<p class="due-date">
					{pregnancy.expecting && due ? `Due ${due}` : "No due date set"}
				</p>
			</div>

			<h3>Baby-question requirements</h3>
			<p>
				{pregnancy.eligible
					? "Saved requirements met"
					: "Not all saved requirements met"}
			</p>

			<ul>
				{#each pregnancy.requirements as requirement (requirement.id)}
					{const text = $derived(requirementText(requirement, pregnancy))}

					<li>
						<strong>{requirementStatus(requirement.met, text.label)}</strong>

						<span>{text.detail}</span>
					</li>
				{/each}
			</ul>

			<p>
				These are saved requirements, not a promise of a question tonight. The
				game also checks runtime conditions, including sleeping at home, and
				chooses overnight events at random.
				{#if pregnancy.kind === "player"}
					Both players must agree to the question.
				{/if}
			</p>
		</div>
	</details>
{/if}

<style>
	.pregnancy {
		font-size: 16px;
		min-width: 0;
	}
	summary {
		cursor: pointer;
		color: var(--study-muted, #694621);
		padding-block: 0.35rem;
		overflow-wrap: anywhere;
	}
	summary:focus-visible {
		outline: 2px solid var(--study-border, #b88b52);
		outline-offset: 2px;
	}
	.status {
		color: inherit;
		margin-left: 0.75rem;
	}
	.content {
		padding-block: 0.5rem;
		border-top: 1px solid var(--study-border, #b88b52);
	}
	h3 {
		margin: 0.75rem 0 0;
		font-size: 1rem;
	}
	.explanation {
		margin-block: 0.5rem;
	}
	.controls {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.75rem;
	}
	.controls p {
		margin: 0;
		min-height: 1.3em;
	}
	.due-date {
		min-width: min(100%, 22rem);
		color: var(--study-muted, #694621);
	}
	ul {
		padding-inline-start: 1.25rem;
	}
	li {
		margin-block: 0.5rem;
	}
	li span {
		display: block;
		color: var(--study-muted, #815327);
	}
	@media (max-width: 480px) {
		.controls .due-date {
			min-height: 2.6em;
		}
		.status {
			display: block;
			margin: 0.25rem 0 0 1rem;
		}
	}
</style>

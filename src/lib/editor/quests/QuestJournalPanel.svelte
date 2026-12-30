<script lang="ts">
	import { Result } from "effect";
	import { useAtomValue } from "effect-atom-svelte";

	import { getResources } from "$lib/editor/resources.svelte.ts";
	import ResourceView from "$lib/ui/kit/ResourceView.svelte";

	import StudyAlert from "../../ui/kit/StudyAlert.svelte";
	import { createFarmerSelectionField } from "../farmers/farmer-selection.ts";
	import FarmerSelector from "../fields/FarmerSelector.svelte";
	import NumberField from "../fields/NumberField.svelte";
	import type { EditorModel } from "../session/editor-model.ts";
	import ConfirmAction from "../workspace/ConfirmAction.svelte";
	import {
		type JournalTitle,
		questFeedback,
		questReason,
	} from "./i18n/quest-labels.svelte.ts";
	import { previewQuestFollowUps } from "./quest-data.ts";
	import { createQuestDomain } from "./quest-domain.ts";
	import type { QuestCompletionResult } from "./quest-operations.ts";
	import QuestNoticeBoard from "./QuestNoticeBoard.svelte";
	import { storyQuestsResource } from "./story-quests.ts";

	const resources = getResources();

	const { followUps, journalName, questCopy } = $derived(
		await resources.questLabels,
	);

	interface Props {
		model: EditorModel;
	}
	let { model }: Props = $props();
	const view = useAtomValue(() => model.atomBindings.view);
	const selection = useAtomValue(() => model.atomBindings.selectedFarmerId);
	const farmerField = $derived(
		createFarmerSelectionField(
			view.current?.farmerChoices ?? [],
			selection.current,
			model,
		),
	);
	const selected = $derived(
		view.current?.questJournals.find(
			(owner) => owner.farmerId === selection.current,
		),
	);
	const domain = $derived(
		selected ? createQuestDomain(selected, model) : undefined,
	);
	let search = $state("");
	const count = $derived(domain?.quests.length ?? 0);
	// Keep command keys and saved values independent of localized card text.
	const cards = $derived(
		(domain?.quests ?? []).map((row) => {
			const title = journalName(row);
			const reason = questReason(row.reason);
			return {
				...row,
				source: row,
				title,
				reason,
				description: questCopy(row.id, "description", row.description),
				objective: questCopy(row.id, "objective", row.objective),
				rewardText:
					row.rewardText &&
					questCopy(row.id, "rewardDescription", row.rewardText),
				fields: {
					reward: {
						...row.fields.reward,
						label: `${title} gold reward`,
						reason,
						formatError: questFeedback,
					},
					days: {
						...row.fields.days,
						label: /* @wc-context: Quest field */ `${title} days left`,
						reason,
						formatError: questFeedback,
					},
				},
			};
		}),
	);
	type DomainQuest = (typeof cards)[number];
	function matches(card: DomainQuest, query: string) {
		return [card.title, card.description, card.objective].some((text) =>
			text.toLowerCase().includes(query.trim().toLowerCase()),
		);
	}
	// Retain matches in the language the user typed, including a selected
	// quest with a draft. Late catalog text can also introduce new matches.
	let matchesAtInput = $state.raw(new Set<string>());
	function captureSearch(query: string) {
		search = query;
		matchesAtInput = new Set(
			cards
				.filter((card) => matches(card, query))
				.map((card) => card.fields.reward.key),
		);
	}
	const rows = $derived(
		cards.filter(
			(card) =>
				matchesAtInput.has(card.fields.reward.key) || matches(card, search),
		),
	);

	let feedback = $state.raw<{
		farmerId: string;
		scope: symbol;
		quest: JournalTitle;
		done: QuestCompletionResult;
	}>();
	function receipt(quest: JournalTitle, done: QuestCompletionResult) {
		const title = journalName(quest);
		const notes = [
			done.removed
				? /* @wc-context: Quest completed */ `Completed ${title}.`
				: `Completed ${title}; collect the reward in-game.`,
		];
		if (done.started.length) notes.push(`Started ${followUps(done.started)}.`);
		if (done.prizeTickets.includes("added"))
			notes.push("A Prize Ticket was added to the backpack.");
		if (done.prizeTickets.includes("noRoom"))
			notes.push(
				"No safe backpack slot was available for the Prize Ticket. Free a slot and add it from Inventory.",
			);
		if (done.skippedFollowUps.length)
			notes.push(
				`The editor could not start ${followUps(done.skippedFollowUps)}.`,
			);
		return notes.join(" ");
	}
	async function completeQuest(quest: DomainQuest, farmerId: string) {
		const scope = model.edits.scope;
		const result = await quest.complete();
		// Completion can remove its own card. Keep the receipt at journal scope, and
		// do not publish a late result beside another selected farmer or reopened file.
		if (
			result &&
			Result.isSuccess(result) &&
			result.success &&
			domain?.farmerId === farmerId &&
			model.edits.scope === scope
		) {
			feedback = { farmerId, scope, quest: quest.source, done: result.success };
		}
		return result;
	}
</script>

<div class="heading">
	<h1>Quest journal</h1>
	<FarmerSelector field={farmerField} />
</div>
<div class="journal-toolbar">
	<label>
		Search quests <input
			class="study-input"
			type="search"
			placeholder="Title, description or objective"
			bind:value={() => search, captureSearch}
		/>
	</label>

	<span>
		{count === 1 ? `${count} journal entry` : `${count} journal entries`}
	</span>
</div>

<details class="journal-help">
	<summary>About quest completion</summary>

	<StudyAlert
		title="Completing a journal quest"
		landmark
	>
		<p>
			Gold stays in the journal to collect in-game. Completion starts supported
			follow-ups and counts Help Wanted quests toward Prize Tickets; requested
			items and friendship are unchanged.
		</p>
	</StudyAlert>
</details>

{#if feedback && feedback.farmerId === domain?.farmerId && feedback.scope === model.edits.scope}
	<StudyAlert
		title="Journal updated"
		tone="success"
		live="polite"
	>
		<p>{receipt(feedback.quest, feedback.done)}</p>
	</StudyAlert>
{/if}

{#if domain?.supported}
	{#if domain.unsupportedCount}
		<p role="status">
			Some imported journal entries cannot be displayed and are preserved.
		</p>
	{/if}

	{#key domain.farmerId}
		<QuestNoticeBoard
			label="Quest notices"
			items={rows.map((quest) => ({
				key: quest.renderKey,
				title: quest.title,
				summary: quest.description,
				status: quest.completed
					? "Reward waiting"
					: quest.helpWanted
						? "Help Wanted"
						: quest.secret
							? "Secret quest"
							: "Quest",
				meta: quest.completed
					? "Collect rewards in-game"
					: quest.timed
						? quest.daysLeft === 1
							? `${quest.daysLeft} day left`
							: `${quest.daysLeft ?? "?"} days left`
						: "No time limit",
			}))}
			empty={domain.quests.length
				? "No quests match your search."
				: "No quests in the journal."}
		>
			{#snippet detail(key)}
				{const quest = $derived(rows.find((row) => row.renderKey === key))}
				{#if quest}
					<section aria-label={`${quest.title} quest`}>
						<header>
							<h2>{quest.title}</h2>

							{#if quest.helpWanted}
								<span class="tag">Help Wanted</span>
							{/if}

							{#if quest.secret}
								<span class="tag">Secret</span>
							{/if}

							{#if quest.completed}
								<span class="tag">Reward waiting</span>
							{/if}
						</header>
						<p>{quest.description}</p>

						{#if !quest.completed && quest.objective}
							<p class="objective">
								{quest.objective}
							</p>
						{/if}

						<div class="fields">
							{#if !quest.secret}
								<NumberField field={quest.fields.reward} />
							{:else if quest.friendshipReward !== undefined}
								<p>
									In-game reward: {quest.friendshipReward} friendship points. The
									editor does not grant friendship.
								</p>
							{/if}

							{#if quest.timed && !quest.completed}
								<NumberField field={quest.fields.days} />
							{:else if !quest.completed}
								<p>No time limit</p>
							{/if}
						</div>

						{#if quest.rewardText}
							<p>Also: {quest.rewardText}</p>
						{/if}

						{#if quest.ticketDue}
							{#if quest.ticketRoom === false}
								<StudyAlert
									tone="warning"
									compact
								>
									<p>
										This completion earns a Prize Ticket, but the backpack has
										no safe destination. Free a slot first, or complete it and
										add the lost ticket manually from Inventory.
									</p>
								</StudyAlert>
							{:else}
								<p>
									Completing this quest earns a Prize Ticket. It is added to an
									existing stack or empty backpack slot when possible.
								</p>
							{/if}
						{/if}

						{#if quest.completed}
							<StudyAlert
								tone="warning"
								compact
							>
								<p>Removing this quest forfeits its uncollected reward.</p>
							</StudyAlert>
						{:else if !quest.canBeCancelled}
							<StudyAlert
								tone="warning"
								compact
							>
								<p>
									The game does not allow this quest to be cancelled. Removing
									it may prevent further progress.
								</p>
							</StudyAlert>
						{/if}

						{#if quest.reason}
							<p role="status">{quest.reason}</p>
						{/if}

						<div class="actions">
							{#if !quest.completed}
								<!-- Only the completion region waits for definitions. Saved
								     fields and removal keep their own controls throughout. -->
								{#if quest.followUpIds.length}
									<ResourceView request={storyQuestsResource.promise}>
										{#snippet loading()}
											<p role="status">Loading quest follow-ups…</p>

											{@render completionAction(
												quest,
												domain.farmerId,
												"",
												true,
											)}
										{/snippet}
										{#snippet ready(definitions)}
											{const preview = $derived(
												previewQuestFollowUps(
													quest.followUpIds,
													definitions,
													domain.host,
												),
											)}

											{#if preview.starts.length}
												<p>Completion starts: {followUps(preview.starts)}.</p>
											{/if}

											{#if preview.skipped.length}
												<StudyAlert
													tone="warning"
													compact
												>
													<p>
														Finish this quest in-game to start {followUps(
															preview.skipped,
														)}. The editor cannot create those follow-ups.
													</p>
												</StudyAlert>
											{/if}

											{@render completionAction(
												quest,
												domain.farmerId,
												followUps(preview.skipped),
												false,
											)}
										{/snippet}
										{#snippet rejected()}
											<StudyAlert
												tone="danger"
												live="assertive"
												compact
											>
												<p>
													Quest follow-ups could not be loaded. Reload the
													editor to try again.
												</p>
											</StudyAlert>

											{@render completionAction(
												quest,
												domain.farmerId,
												"",
												true,
											)}
										{/snippet}
									</ResourceView>
								{:else}
									{@render completionAction(quest, domain.farmerId, "", false)}
								{/if}
							{/if}

							<ConfirmAction
								title={`Remove ${quest.title}?`}
								description={[
									"Remove this quest from the journal without granting rewards or starting follow-ups.",
									quest.completed
										? "Its uncollected reward will be forfeited."
										: !quest.canBeCancelled
											? "The game does not allow cancelling it; removing it may prevent further progress."
											: "",
									"Undo restores it.",
								]
									.filter(Boolean)
									.join(" ")}
								label={`Remove ${quest.title}`}
								disabled={!quest.supported}
								formatError={questFeedback}
								commit={quest.remove}
							/>
						</div>
					</section>
				{/if}
			{/snippet}
		</QuestNoticeBoard>
	{/key}
{:else}
	<p role="status">
		{questReason(domain?.reason) ?? "No supported farmer is available."}
	</p>
{/if}

{#snippet completionAction(
	quest: DomainQuest,
	farmerId: string,
	skipped: string,
	waiting: boolean,
)}
	<ConfirmAction
		title={`Complete ${quest.title}?`}
		description={[
			"Complete this quest and start its supported follow-ups in one Undo step. Gold remains in the journal to collect in-game. Requested items and friendship are unchanged.",
			quest.ticketDue
				? quest.ticketRoom === false
					? "This completion earns a Prize Ticket, but there is no safe backpack destination. The ticket will not be added; free a slot first or add it manually afterward."
					: "This completion earns a Prize Ticket if the backpack has room."
				: "",
			skipped ? `Unsupported follow-ups will not start: ${skipped}.` : "",
		]
			.filter(Boolean)
			.join(" ")}
		label={`Complete ${quest.title}`}
		disabled={!quest.supported || waiting}
		formatError={questFeedback}
		commit={() => completeQuest(quest, farmerId)}
	/>
{/snippet}

<style>
	.heading,
	header,
	.actions,
	.journal-toolbar {
		display: flex;
		align-items: center;
		gap: 12px;
		flex-wrap: wrap;
	}
	.heading,
	.journal-toolbar {
		justify-content: space-between;
	}
	h1,
	h2 {
		margin: 0;
	}
	h2 {
		font-size: 27px;
		color: var(--notice-ink);
		overflow-wrap: anywhere;
	}
	p {
		line-height: 1.4;
	}
	.journal-toolbar {
		margin-block: 20px 12px;
	}
	.journal-toolbar label {
		display: grid;
		gap: 6px;
		width: min(100%, 360px);
	}
	.journal-toolbar span {
		color: #694621;
		font-size: 18px;
	}
	.journal-help {
		margin-bottom: 20px;
	}
	.journal-help summary {
		cursor: pointer;
		padding-block: 8px;
		min-height: 44px;
		color: #694621;
	}
	section {
		min-width: 0;
		color: var(--notice-ink);
	}
	header {
		padding-bottom: 16px;
		border-bottom: 2px solid var(--notice-rule);
	}
	.tag {
		font-size: 16px;
		border: 1px solid var(--notice-rule);
		padding: 3px 7px;
		background: #f6dca7;
	}
	.fields {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 16px;
		margin-block: 20px;
		padding-top: 16px;
		border-top: 1px solid var(--notice-rule);
	}
	.objective {
		border-left: 3px solid var(--notice-accent);
		padding: 10px 14px;
		background: #f6e4bb;
		color: #715124;
	}
	.actions {
		flex-wrap: wrap;
		margin-top: 24px;
		padding-top: 16px;
		border-top: 2px solid var(--notice-rule);
	}
	.actions p {
		flex-basis: 100%;
		margin: 0;
	}
	@media (max-width: 1100px) and (min-width: 901px), (max-width: 480px) {
		.fields {
			grid-template-columns: minmax(0, 1fr);
		}
	}
</style>

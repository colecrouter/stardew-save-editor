<script lang="ts">
	import { useAtomValue } from "effect-atom-svelte";
	import { tick } from "svelte";

	import StudyAlert from "../../ui/kit/StudyAlert.svelte";
	import type { EditorModel } from "../session/editor-model.ts";
	import ConfirmAction from "../workspace/ConfirmAction.svelte";
	import { completeSpringForaging } from "./bundle-operations.ts";

	let { model }: { model: EditorModel } = $props();

	// Hooks subscribe through the nearest file provider. Keep the accessor object:
	// destructuring .current would capture a stale non-reactive value.
	const view = useAtomValue(() => model.atomBindings.view);
	const pending = useAtomValue(() => model.atomBindings.pending);
	let revision: number | undefined;
	let result = $state<HTMLParagraphElement>();
</script>

<h1>Bundles</h1>
<section class="study-pane">
	<h2>Spring Foraging</h2>
	<p>
		This prototype supports one vanilla bundle: Wild Horseradish, Daffodil,
		Leek, and Dandelion.
	</p>
	{#if !view.current?.bundle.supported}
		<StudyAlert
			tone="warning"
			live="polite"
			compact
		>
			<p>{view.current?.bundle.reason}</p>
		</StudyAlert>
	{:else if view.current.bundle.completed}
		<p
			role="status"
			tabindex="-1"
			bind:this={result}
		>
			Complete. {view.current.bundle.rewardAvailable
				? "30 Spring Seeds are available to collect in game."
				: "The reward has already been collected."}
		</p>
	{:else}
		<p>
			Mark all four donations complete and make 30 Spring Seeds available in
			game. Items stay in your inventory. If this finishes the room, its repair
			and completion flags are included.
		</p>
		<ConfirmAction
			title="Complete Spring Foraging?"
			description="All four donations and the pending reward will change together. Any resulting room flags are included. You can undo this action."
			label="Complete bundle"
			oncomplete={() => {
				void tick().then(() => result?.focus());
			}}
			disabled={pending.current > 0}
			prepare={() => {
				revision = view.current?.revision;
			}}
			commit={() => model.commands.transact(completeSpringForaging(), revision)}
		/>
	{/if}
</section>

<style>
	section {
		padding: 20px;
		max-width: 680px;
	}
	p {
		line-height: 1.4;
	}
</style>

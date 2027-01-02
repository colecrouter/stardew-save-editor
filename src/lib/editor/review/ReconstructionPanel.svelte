<script lang="ts">
	import StudyAlert from "../../ui/kit/StudyAlert.svelte";
	import StudyCheckbox from "../../ui/kit/StudyCheckbox.svelte";
	import { getEditorPanel } from "../session/panel-context.ts";
	import EditorPanelLink from "../workspace/EditorPanelLink.svelte";

	let { onsection }: { onsection?: (section: string) => void } = $props();
	const { reconstructionSteps } = getEditorPanel();

	// Each step hands off to the normal editor section so it uses the same
	// validation, farmer selection, and history as an ordinary edit.
	// Translate the visible instructions in place. Route IDs also key the
	// session checklist and must remain stable across language changes.
	const steps = $derived([
		{
			section: "calendar",
			label: "Date and weather",
			detail: "Set the calendar date you remember.",
		},
		{
			section: "character",
			label: "Character",
			detail: "Set money, skills, and professions.",
		},
		{
			section: "inventory",
			label: "Inventory",
			detail: "Add items to the selected farmer’s backpack.",
		},
		{
			section: "relationships",
			label: "Relationships",
			detail: "Enter remembered friendship levels.",
		},
		{
			section: "community",
			label: "Community Center & Joja",
			detail: "Restore known bundle or project progress.",
		},
		{
			section: "recipes",
			label: "Recipes",
			detail: "Restore recipe knowledge and production counts.",
		},
		{
			section: "progress",
			label: "Progress",
			detail: "Enter crop shipment counts and check completion requirements.",
		},
		{
			section: "review",
			label: "Review changes",
			detail: "Check the pending edits, then use Export save.",
		},
	]);
</script>

<h1>Rebuild lost progress</h1>

<StudyAlert
	title="Lost your farm and starting over?"
	landmark
>
	<p>
		If you’ve lost your old save and opened a new farm here, this guide helps
		you get back to where you left off. Start with what matters most to you,
		like the tools you used, the friends you made, or the bundles you finished.
	</p>

	<p>
		Keep a copy of your new farm’s save folder before editing. Each step opens
		the place to make those changes to the farm you have open. Mark steps done
		as you go, skip anything you don’t remember, and review your changes before
		exporting.
	</p>
</StudyAlert>

<ol>
	{#each steps as step (step.section)}
		<li>
			<p>{step.detail}</p>

			<div class="step-actions">
				<EditorPanelLink
					section={step.section}
					onselect={onsection}
				>
					{step.label}
				</EditorPanelLink>

				<!-- @wc-context: Recovery guide step completed -->
				<StudyCheckbox
					label="Done"
					aria-label={`Mark ${step.label} done`}
					checked={reconstructionSteps.has(step.section)}
					onchange={(event) => {
						if (event.currentTarget.checked)
							reconstructionSteps.add(step.section);
						else reconstructionSteps.delete(step.section);
					}}
				/>
			</div>
		</li>
	{/each}
</ol>

<style>
	li {
		margin-block: 12px;
	}

	li p {
		margin-block: 4px;
	}

	.step-actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px 16px;
	}
</style>

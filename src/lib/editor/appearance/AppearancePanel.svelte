<script lang="ts">
	import { useAtomValue } from "effect-atom-svelte";

	import ResourceView from "$lib/ui/kit/ResourceView.svelte";

	import StudyAlert from "../../ui/kit/StudyAlert.svelte";
	import ColorField from "../fields/ColorField.svelte";
	import SelectField from "../fields/SelectField.svelte";
	import StepperField from "../fields/StepperField.svelte";
	import TextField from "../fields/TextField.svelte";
	import type { EditorModel } from "../session/editor-model.ts";
	import EditorPanelLink from "../workspace/EditorPanelLink.svelte";
	import { createAppearanceDomain } from "./appearance-domain.ts";
	import { farmerAppearanceResource } from "./farmer-appearance.ts";
	import FarmerPortrait from "./FarmerPortrait.svelte";

	interface Props {
		model: EditorModel;
		oninventory?: (() => void) | undefined;
	}
	let { model, oninventory }: Props = $props();
	const view = useAtomValue(() => model.atomBindings.view);
	const selection = useAtomValue(() => model.atomBindings.selectedFarmerId);
	const selected = $derived(
		view.current?.appearances.find(
			(owner) => owner.farmerId === selection.current,
		),
	);
	const domain = $derived(
		selected && view.current
			? createAppearanceDomain(selected, model)
			: undefined,
	);
</script>

{#if domain?.supported}
	{#key domain.farmerId}
		<div class="appearance-layout">
			<aside aria-label="Farmer preview">
				<h2 data-sentry-mask="">{domain.name.value ?? "Farmer"}</h2>

				<FarmerPortrait farmer={domain.portrait} />

				<div class="preview-note">
					<EditorPanelLink
						section="inventory"
						onselect={oninventory}
					>
						Edit clothing in Inventory
					</EditorPanelLink>
				</div>
			</aside>

			<div class="dresser">
				<section
					class="identity"
					aria-label="Identity"
				>
					<h2>Identity</h2>

					<div class="field-grid">
						<TextField
							field={domain.name}
							sensitive
						/>
						<TextField
							field={domain.favorite}
							sensitive
						/>
						<SelectField field={domain.gender} />
					</div>
				</section>

				<section
					class="style-controls"
					aria-label="Style"
				>
					<h2>Style</h2>

					<div class="field-grid">
						<!-- Identity and colors bind to the save while the style
						     controls wait for their picker ranges. -->
						<ResourceView request={farmerAppearanceResource.promise}>
							{#snippet loading()}
								<p role="status">Loading style options…</p>
							{/snippet}
							{#snippet ready(catalog)}
								{#each domain.numbers(catalog) as field (field.key)}
									<StepperField {field} />
								{/each}
							{/snippet}
							{#snippet rejected()}
								<StudyAlert
									tone="danger"
									live="assertive"
									compact
								>
									<p>Style options could not be loaded.</p>
								</StudyAlert>
							{/snippet}
						</ResourceView>
					</div>
				</section>

				<section aria-label="Colors">
					<h2>Colors</h2>

					<div class="field-grid">
						{#each domain.colors as field (field.key)}
							<ColorField {field} />
						{/each}
					</div>
				</section>
			</div>
		</div>
	{/key}
{:else}
	<StudyAlert
		title="Appearance unavailable"
		tone="warning"
	>
		<p>{domain?.reason ?? "No supported farmer is available."}</p>
	</StudyAlert>
{/if}

<style>
	.appearance-layout {
		display: grid;
		grid-template-columns: 240px minmax(0, 1fr);
		max-width: 960px;
		gap: 24px;
		align-items: start;
	}
	aside {
		min-width: 0;
		background: #f5dbab;
		border: 2px solid #b98b52;
		padding: 18px;
		position: sticky;
		top: 0;
	}
	aside h2 {
		text-align: center;
		overflow-wrap: anywhere;
		margin-bottom: 16px;
	}
	h2 {
		font-size: 25px;
		margin: 0 0 18px;
	}
	.preview-note {
		color: #694621;
		font-size: 17px;
		line-height: 1.4;
		margin: 16px 0 0;
	}
	.dresser {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 20px;
		min-width: 0;
	}
	/* Arrow targets reserve 44px each; give every style selector a full row,
	   even where identity and color fields can comfortably share columns. */
	.dresser .style-controls .field-grid {
		grid-template-columns: minmax(0, 1fr);
	}
	.identity .field-grid {
		grid-template-columns: repeat(3, minmax(0, 1fr));
	}
	section:first-child {
		grid-column: 1 / -1;
	}
	section:not(:first-child) .field-grid {
		grid-template-columns: minmax(0, 1fr);
	}
	section {
		border: 2px solid #b98b52;
		background: #fff1d2;
		padding: 20px;
		min-width: 0;
	}
	.field-grid {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 20px 16px;
	}
	@media (width > 900px) and (pointer: fine) {
		/* Fit more appearance controls beside the farmer preview. Keep
		   the preview column and arrow targets large enough for their art. */
		.appearance-layout,
		.dresser {
			gap: 14px;
		}
		section {
			padding: 14px;
		}
		h2 {
			margin-bottom: 12px;
		}
		.field-grid {
			gap: 12px 10px;
		}
	}
	@media (max-width: 1000px) {
		.identity .field-grid {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
		.dresser {
			grid-template-columns: minmax(0, 1fr);
		}
		section:not(:first-child) .field-grid {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
	}
	@media (max-width: 650px) {
		.appearance-layout {
			grid-template-columns: minmax(0, 1fr);
		}
		/* Let the first editable fields follow the mirror closely on phones. */
		.appearance-layout,
		.dresser,
		.field-grid {
			gap: 12px;
		}
		aside {
			padding: 12px;
			position: static;
		}
		/* Only the dresser uses the larger phone sprite. The roster shares
           the portrait component and sets its own scale for its narrow column. */
		aside :global(.preview) {
			--appearance-scale: 4;
			min-height: 168px;
			padding: 10px;
		}
		aside h2,
		section h2 {
			margin-bottom: 8px;
		}
		.preview-note {
			margin-top: 8px;
		}
		section {
			padding: 12px;
		}
	}
	@media (max-width: 380px) {
		.identity .field-grid {
			grid-template-columns: minmax(0, 1fr);
		}
		.field-grid,
		section:not(:first-child) .field-grid {
			grid-template-columns: minmax(0, 1fr);
		}
	}
</style>

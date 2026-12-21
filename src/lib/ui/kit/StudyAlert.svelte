<script lang="ts">
	import "./styles.css";
	import type { Snippet } from "svelte";

	let {
		title,
		tone = "info",
		live,
		compact = false,
		heading = "h3",
		landmark = false,
		children,
	}: {
		title?: string;
		tone?: "info" | "success" | "warning" | "danger";
		compact?: boolean;
		heading?: "h2" | "h3" | "h4";
		landmark?: boolean;
		live?: "polite" | "assertive";
		children: Snippet;
	} = $props();
</script>

<!-- Static notices do not announce on every mount. Callers opt into live feedback
     for dynamic outcomes; the icon is decorative because the text carries the message. -->
<svelte:element
	this={landmark ? "aside" : "div"}
	aria-label={landmark ? title : undefined}
	class={[
		"study-kit",
		"study-notice",
		`study-notice--${tone}`,
		{ "study-notice--compact": compact },
	]}
	role={live === "assertive"
		? "alert"
		: live === "polite"
			? "status"
			: undefined}
>
	<span
		class="study-notice-icon"
		aria-hidden="true"
	></span>

	<div>
		{#if title}
			<svelte:element
				this={heading}
				class="study-notice-title study-display-font"
			>
				{title}
			</svelte:element>
		{/if}

		<div class="study-notice-body">{@render children()}</div>
	</div>
</svelte:element>

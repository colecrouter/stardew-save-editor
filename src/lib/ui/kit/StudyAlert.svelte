<script lang="ts">
	import "./styles.css";
	import type { Snippet } from "svelte";

	let {
		title,
		tone = "info",
		live,
		compact = false,
		children,
	}: {
		title: string;
		tone?: "info" | "success" | "warning" | "danger";
		compact?: boolean;
		live?: "polite" | "assertive";
		children: Snippet;
	} = $props();
</script>

<!-- Static notices do not announce on every mount. Callers opt into live feedback
     for dynamic outcomes; the icon is redundant with the explicit text heading. -->
<div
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
		<h3 class="study-notice-title">{title}</h3>

		<div class="study-notice-body">{@render children()}</div>
	</div>
</div>

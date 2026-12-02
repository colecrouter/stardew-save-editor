<script lang="ts">
	import { onMount, type Snippet } from "svelte";
	import { on } from "svelte/events";
	import { SvelteMap } from "svelte/reactivity";

	import {
		type MapCamera,
		type MapTile,
		tileToViewport,
		type ViewportPoint,
		viewportToTile,
		zoomAt,
	} from "./tile-camera.ts";

	let {
		width,
		height,
		tileSize,
		label,
		describedBy,
		onFocusChange,
		scene,
		overlay,
		onTile,
		onKey,
		onTileArrow,
	}: {
		width: number;
		height: number;
		tileSize: number;
		label: string;
		describedBy?: string;
		onFocusChange?: (focused: boolean) => void;
		scene: Snippet;
		overlay?: Snippet;
		onTile: (tile: MapTile) => void;
		onKey?: (event: KeyboardEvent) => void;
		onTileArrow?: (direction: MapTile) => boolean;
	} = $props();

	let viewport: HTMLDivElement;
	let camera = $state.raw<MapCamera>({
		origin: { x: 0, y: 0 },
		pixelsPerTile: 12,
	});
	const scale = $derived(camera.pixelsPerTile / tileSize);
	// Pointer bookkeeping is local to the gesture. Only the camera affects rendering.
	const pointers = new SvelteMap<number, ViewportPoint>();
	let tapOrigin: ViewportPoint | undefined;

	onMount(() => {
		fit();
		// Pointer events already handle map taps. Suppress the separate touch
		// click, which can hit a newly revealed toolbar button after a pick.
		const stopTouch = on(
			viewport,
			"touchend",
			(event) => event.preventDefault(),
			{
				passive: false,
			},
		);
		const stopWheel = on(viewport, "wheel", wheel, { passive: false });
		return () => {
			stopTouch();
			stopWheel();
		};
	});

	/** Focus the map after an inspector action starts keyboard picking. */
	export function focus() {
		viewport.focus({ preventScroll: true });
	}

	function localPoint(event: MouseEvent): ViewportPoint {
		const rect = viewport.getBoundingClientRect();
		return { x: event.clientX - rect.left, y: event.clientY - rect.top };
	}

	function wheel(event: WheelEvent) {
		// An unfocused map leaves the page scrollable. Preserve browser-level
		// zoom gestures and normalize wheel units before scaling at the pointer.
		if (
			!viewport.matches(":focus") ||
			event.ctrlKey ||
			event.metaKey ||
			event.deltaY === 0
		)
			return;
		event.preventDefault();
		const unit =
			event.deltaMode === 1
				? 16
				: event.deltaMode === 2
					? viewport.clientHeight
					: 1;
		const delta = Math.max(-240, Math.min(240, event.deltaY * unit));
		zoom(localPoint(event), Math.exp(-delta / 400));
	}

	function pointerTile(event: PointerEvent): MapTile | null {
		const point = localPoint(event);
		if (
			point.x < 0 ||
			point.y < 0 ||
			point.x >= viewport.clientWidth ||
			point.y >= viewport.clientHeight
		)
			return null;
		const tile = viewportToTile(camera, point);
		return tile.x >= 0 && tile.y >= 0 && tile.x < width && tile.y < height
			? tile
			: null;
	}

	function zoom(anchor: ViewportPoint, factor: number) {
		// Cap zoom so the viewport remains usable with both small and large maps.
		camera = zoomAt(
			camera,
			anchor,
			Math.min(
				64,
				Math.max(Math.min(3, fitScale()), camera.pixelsPerTile * factor),
			),
		);
	}

	function pan(dx: number, dy: number) {
		// Leave part of the map in view even after a long drag.
		const edge = 32;
		camera = {
			...camera,
			origin: {
				x: Math.max(
					edge - width * camera.pixelsPerTile,
					Math.min(viewport.clientWidth - edge, camera.origin.x + dx),
				),
				y: Math.max(
					edge - height * camera.pixelsPerTile,
					Math.min(viewport.clientHeight - edge, camera.origin.y + dy),
				),
			},
		};
	}

	function down(event: PointerEvent) {
		if (event.button !== 0 || pointers.size >= 2) return;
		const point = localPoint(event);
		// Any second pointer turns the gesture into navigation for its full lifetime.
		tapOrigin = pointers.size === 0 ? point : undefined;
		pointers.set(event.pointerId, point);
		focus();
		viewport.setPointerCapture(event.pointerId);
	}

	function move(event: PointerEvent) {
		const previous = pointers.get(event.pointerId);
		if (!previous) return;
		const point = localPoint(event);
		pointers.set(event.pointerId, point);
		const other = [...pointers].find(([id]) => id !== event.pointerId)?.[1];
		if (other) {
			// Zoom about the old midpoint, then follow the moving midpoint.
			const distance = Math.hypot(previous.x - other.x, previous.y - other.y);
			if (distance > 0)
				zoom(
					{ x: (previous.x + other.x) / 2, y: (previous.y + other.y) / 2 },
					Math.hypot(point.x - other.x, point.y - other.y) / distance,
				);
			pan((point.x - previous.x) / 2, (point.y - previous.y) / 2);
			return;
		}
		// A little finger drift still counts as selection. Apply the whole
		// initial delta only when the gesture first crosses the pan threshold.
		if (
			tapOrigin &&
			Math.hypot(point.x - tapOrigin.x, point.y - tapOrigin.y) < 6
		)
			return;
		const start = tapOrigin ?? previous;
		tapOrigin = undefined;
		pan(point.x - start.x, point.y - start.y);
	}

	function end(event: PointerEvent) {
		if (!pointers.delete(event.pointerId)) return;
		const start = tapOrigin;
		tapOrigin = undefined;
		if (event.type !== "pointerup" || !start) return;
		const point = localPoint(event);
		if (Math.hypot(point.x - start.x, point.y - start.y) >= 6) return;
		const tile = pointerTile(event);
		if (!tile) return;
		onTile(tile);
	}

	function fitScale() {
		// Use the same lower bound for zoom so a narrow viewport never jumps
		// above its fitted scale when the user tries to zoom out.
		return Math.min(
			viewport.clientWidth / width,
			viewport.clientHeight / height,
		);
	}

	export function fit() {
		// Center the complete map after a reset, including on narrow phones.
		const pixelsPerTile = fitScale();
		camera = {
			pixelsPerTile,
			origin: {
				x: (viewport.clientWidth - width * pixelsPerTile) / 2,
				y: (viewport.clientHeight - height * pixelsPerTile) / 2,
			},
		};
	}

	export function zoomFromCenter(factor: number) {
		zoom({ x: viewport.clientWidth / 2, y: viewport.clientHeight / 2 }, factor);
		pan(0, 0);
	}
	export function centerTile() {
		const center = viewportToTile(camera, {
			x: viewport.clientWidth / 2,
			y: viewport.clientHeight / 2,
		});
		return {
			x: Math.min(width - 1, Math.max(0, center.x)),
			y: Math.min(height - 1, Math.max(0, center.y)),
		};
	}

	/** Bring an offscreen coordinate into view without disturbing the current zoom. */
	export function revealTile(
		tile: MapTile,
		visibility: "center" | "whole" = "center",
	) {
		if (viewport.clientWidth === 0) return;
		const point = tileToViewport(camera, tile);
		const size = camera.pixelsPerTile;
		if (visibility === "whole") {
			if (
				point.x < 0 ||
				point.y < 0 ||
				point.x + size > viewport.clientWidth ||
				point.y + size > viewport.clientHeight
			)
				pan(
					viewport.clientWidth / 2 - point.x,
					viewport.clientHeight / 2 - point.y,
				);
			return;
		}
		const x = point.x + size / 2;
		const y = point.y + size / 2;
		if (
			x < 0 ||
			y < 0 ||
			x >= viewport.clientWidth ||
			y >= viewport.clientHeight
		)
			pan(viewport.clientWidth / 2 - x, viewport.clientHeight / 2 - y);
	}

	const arrows: Readonly<Record<string, MapTile>> = {
		ArrowLeft: { x: -1, y: 0 },
		ArrowRight: { x: 1, y: 0 },
		ArrowUp: { x: 0, y: -1 },
		ArrowDown: { x: 0, y: 1 },
	};

	function keydown(event: KeyboardEvent) {
		// The scene can consume edit keys. Shift+Arrow always navigates the
		// camera, while bare arrows can move a scene-owned tile cursor.
		if (
			event.target !== viewport ||
			event.altKey ||
			event.ctrlKey ||
			event.metaKey
		)
			return;
		onKey?.(event);
		if (
			!event.defaultPrevented &&
			(event.key === "+" || event.key === "=" || event.key === "-")
		) {
			event.preventDefault();
			zoomFromCenter(event.key === "-" ? 0.8 : 1.25);
		}
		if (event.defaultPrevented || !Object.hasOwn(arrows, event.key)) return;
		const direction = arrows[event.key];
		if (!direction) return;
		event.preventDefault();
		if (!event.shiftKey && onTileArrow?.(direction)) return;
		const step = 48;
		pan(-direction.x * step, -direction.y * step);
	}
</script>

<!-- The application region owns custom pointer and keyboard navigation. -->
<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
<div
	class="viewport"
	role="application"
	aria-label={label}
	aria-describedby={describedBy}
	onfocus={() => onFocusChange?.(true)}
	onblur={() => onFocusChange?.(false)}
	tabindex="0"
	onkeydown={keydown}
	bind:this={viewport}
	onpointerdown={down}
	onpointermove={move}
	onpointerup={end}
	onpointercancel={end}
	onlostpointercapture={end}
>
	<div
		class="world"
		aria-hidden="true"
		style:transform={`translate(${camera.origin.x}px, ${camera.origin.y}px) scale(${scale})`}
	>
		{@render scene()}
	</div>

	{@render overlay?.()}
</div>

<style>
	.viewport {
		position: relative;
		overflow: hidden;
		height: var(--tile-viewport-height, clamp(240px, 48dvh, 540px));
		background: var(--tile-viewport-background, #30271e);
		touch-action: none;
		cursor: grab;
	}

	.viewport:active {
		cursor: grabbing;
	}

	.world {
		position: absolute;
		transform-origin: top left;
		pointer-events: none;
	}
</style>

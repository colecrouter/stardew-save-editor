import { beforeEach, vi } from "vitest";

/** Targeted drag-controller tests dispatch synthetic PointerEvents, which do
 * not create the active browser pointer required by native capture. Mock only
 * capture bookkeeping in those suites; real driver interactions retain it. */
export function installSyntheticPointerCapture() {
	beforeEach(() => {
		const capture = vi
			.spyOn(Element.prototype, "setPointerCapture")
			.mockImplementation(() => {});
		const release = vi
			.spyOn(Element.prototype, "releasePointerCapture")
			.mockImplementation(() => {});
		return () => {
			capture.mockRestore();
			release.mockRestore();
		};
	});
}

/** Drive the pointer handler synchronously when the test controls animation
 * frames. Svelte's testing-library wrapper calls tick(), which queues a frame
 * of its own in async mode and would interfere with the manual drag clock. */
export function dispatchDragPointer(
	target: Element,
	type: "pointerdown" | "pointermove" | "pointercancel",
	init: PointerEventInit,
) {
	target.dispatchEvent(
		new PointerEvent(type, { bubbles: true, cancelable: true, ...init }),
	);
}

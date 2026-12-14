import { render } from "@testing-library/svelte";
import { expect, it } from "vitest";

import BackpackItemVisual from "../../src/lib/editor/inventory/BackpackItemVisual.svelte";
import { readItemVisual } from "../../src/lib/editor/inventory/item-presentation.ts";
import { testItemMetadata } from "../helpers/item-metadata.ts";

it.each([
	undefined,
	Object.freeze({
		itemId: "mod.unknown",
		$type: "$unknown",
		$xmlType: { name: "ModdedItem", namespace: "" },
	}),
])(
	"distinguishes unreadable item pictures from empty slots without changing saved data",
	(raw) => {
		const before = raw && structuredClone(raw);
		const page = render(BackpackItemVisual, {
			visual: readItemVisual(raw, testItemMetadata),
		});
		try {
			expect(page.container.querySelector("svg.unknown-item")).toBeTruthy();
			expect(page.container.textContent).toContain("Saved data is preserved");
			expect(raw).toEqual(before);
		} finally {
			page.unmount();
		}
	},
);

it("keeps known quality when a catalog references an unshipped sprite sheet", () => {
	const rect = { x: 0, y: 0, width: 16, height: 16 };
	const { container } = render(BackpackItemVisual, {
		visual: {
			sheet: "UnshippedModdedSheet.png",
			sheetSize: { width: 16, height: 16 },
			sourceRect: rect,
			layers: [{ rect }],
			quality: 4,
		},
	});
	expect(container.querySelector("svg.unknown-item")).toBeTruthy();
	expect(container.querySelector("svg.quality-badge")).toBeTruthy();
	expect(container.querySelector("image")).toBeNull();
});

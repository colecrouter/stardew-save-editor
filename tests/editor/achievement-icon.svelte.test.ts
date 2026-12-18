import { fireEvent, render, waitFor } from "@testing-library/svelte";
import { expect, it } from "vitest";

import achievementArtwork from "../../src/lib/editor/progress/achievement-artwork.json";
import AchievementIcon from "../../src/lib/editor/progress/AchievementIcon.svelte";
import { requireInstance } from "../helpers/assertions.ts";

it.each([false, true])(
	"selects the Steam artwork with recorded=%s",
	async (recorded) => {
		const { container, unmount } = render(AchievementIcon, {
			id: 40,
			recorded,
		});
		try {
			// Check the selected variant and exercise the fallback without waiting for Steam.
			const image = requireInstance(
				container.querySelector("img"),
				HTMLImageElement,
			);
			const artwork = achievementArtwork.achievements["40"];
			expect(image.getAttribute("src")).toBe(
				artwork[recorded ? "unlocked" : "locked"].url,
			);
			expect(image.crossOrigin).toBe("anonymous");
			await fireEvent.error(image);
			expect(container.contains(image)).toBe(false);
			expect(container.querySelector(".study-icon")).not.toBeNull();
		} finally {
			unmount();
		}
	},
);

it("pixelates concealed artwork and restores the sharp icon when revealed", async () => {
	const { container, rerender, unmount } = render(AchievementIcon, {
		id: 40,
		recorded: false,
		concealed: true,
	});
	try {
		// Verify real sampled pixels, rather than accepting an empty canvas as
		// successful concealment. The original image must remain visually hidden.
		const canvas = requireInstance(
			container.querySelector("canvas"),
			HTMLCanvasElement,
		);
		const image = requireInstance(
			container.querySelector("img"),
			HTMLImageElement,
		);
		// Supply a deterministic pixel source after the URL selection tested above.
		image.src =
			"data:image/svg+xml," +
			encodeURIComponent(
				'<svg xmlns="http://www.w3.org/2000/svg" width="6" height="6"><rect width="6" height="6" fill="red"/></svg>',
			);
		expect([canvas.width, canvas.height]).toEqual([6, 6]);
		await waitFor(() => {
			const pixels = canvas.getContext("2d")?.getImageData(0, 0, 6, 6).data;
			expect(pixels?.some((channel) => channel > 0)).toBe(true);
		});
		expect(getComputedStyle(image).opacity).toBe("0");
		expect(getComputedStyle(canvas).imageRendering).toBe("pixelated");
		await rerender({ id: 40, recorded: false, concealed: false });
		expect(container.querySelector("canvas")).toBeNull();
		expect(getComputedStyle(image).opacity).toBe("1");
		// Re-concealing an already-loaded image must paint the newly mounted canvas.
		await rerender({ id: 40, recorded: false, concealed: true });
		await waitFor(() => {
			const restored = requireInstance(
				container.querySelector("canvas"),
				HTMLCanvasElement,
			);
			expect(
				restored
					.getContext("2d")
					?.getImageData(0, 0, 6, 6)
					.data.some((channel) => channel > 0),
			).toBe(true);
		});
	} finally {
		unmount();
	}
});

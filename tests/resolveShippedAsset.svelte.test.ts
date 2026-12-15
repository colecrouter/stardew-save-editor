import { render, screen } from "@testing-library/svelte";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { asset } from "$app/paths";
import VillagerPortrait from "$lib/editor/relationships/VillagerPortrait.svelte";
import { resolveShippedAsset } from "$lib/ui/art/resolveShippedAsset.ts";

vi.mock("$app/paths", () => ({
	// Keep the real generated manifest, but exercise a non-root deployment URL.
	asset: vi.fn<(path: string) => string>(
		(path: string) => `/stardew-save-editor/${path}`,
	),
}));

beforeEach(() => vi.clearAllMocks());

describe("runtime asset references", () => {
	it.each([
		"/assets/buildings/Shipping Bin.png",
		"assets/buildings/Shipping%20Bin.png",
	])("resolves an installed sheet from %s", (reference) => {
		expect(resolveShippedAsset(reference)).toBe(
			"/stardew-save-editor/assets/buildings/Shipping Bin.png",
		);
		expect(asset).toHaveBeenCalledWith("assets/buildings/Shipping Bin.png");
	});

	it.each([
		"assets/portraits/Unknown Modded Villager.png",
		"assets/portraits/%ZZ.png",
	])("keeps an unavailable reference absent: %s", (reference) => {
		expect(resolveShippedAsset(reference)).toBeUndefined();
		expect(asset).not.toHaveBeenCalled();
	});

	it("shows an unknown villager's initial without requesting a guessed image", () => {
		const { container } = render(VillagerPortrait, {
			name: "Unknown Modded Villager",
		});
		expect(screen.getByText("U")).toBeTruthy();
		expect(container.querySelector("img")).toBeNull();
	});
});

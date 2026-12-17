import { render, waitFor } from "@testing-library/svelte";
import { describe, expect, it, vi } from "vitest";

import BuildingSprite from "../src/lib/ui/art/BuildingSprite.svelte";

vi.mock("$app/paths", () => ({
	// Kit 3 accepts asset-relative paths and inserts the deployment separator.
	// Exercise the same non-root deployment used by GitHub Pages.
	asset: (file: string) => `/stardew-save-editor/${file}`,
}));

// Wait for the shared artwork catalog before inspecting its rendered crop.
const sprite = (container: HTMLElement) =>
	waitFor(() => {
		const node = container.querySelector<HTMLElement>(".item");
		if (!node) throw new Error("Expected a building sprite");
		return node;
	});

describe("BuildingSprite", () => {
	it("uses the deployment base for both building and scenery assets", async () => {
		const { container } = render(BuildingSprite, {
			building: { name: "Shipping Bin" },
		});
		// CSSOM can percent-encode spaces in the asset filename.
		expect(
			decodeURI((await sprite(container)).style.getPropertyValue("--sprite")),
		).toBe('url("/stardew-save-editor/assets/buildings/Shipping Bin.png")');
		expect(
			container
				.querySelector<HTMLElement>(".wrapper")
				?.style.getPropertyValue("--scenery"),
		).toBe('url("/stardew-save-editor/assets/daybg.png")');
	});

	it.each([
		["Farmhouse", 160, 144],
		["Junimo Hut", 48, 64],
		["Fish Pond", 80, 80],
	])("keeps the complete %s menu frame", async (name, width, height) => {
		const { container } = render(BuildingSprite, { building: { name } });
		const node = await sprite(container);
		expect(node.style.width).toBe(`${width}px`);
		expect(node.style.height).toBe(`${height}px`);
	});

	it("selects the repaired greenhouse unless the unlock flag explicitly selects ruins", async () => {
		const { container, rerender } = render(BuildingSprite, {
			building: { name: "Greenhouse" },
		});
		// Cropping a nonzero source rectangle moves the image up, never down.
		expect((await sprite(container)).style.getPropertyValue("--y")).toBe(
			"-160px",
		);
		await rerender({ building: { name: "Greenhouse", repaired: false } });
		expect((await sprite(container)).style.getPropertyValue("--y")).toBe("0px");
		await rerender({ building: { name: "Greenhouse", repaired: true } });
		expect((await sprite(container)).style.getPropertyValue("--y")).toBe(
			"-160px",
		);
	});

	it("uses the complete pet bowl illustration including its platform", async () => {
		const { container } = render(BuildingSprite, {
			building: { name: "Pet Bowl" },
		});
		expect((await sprite(container)).style.getPropertyValue("--x")).toBe("0px");
	});

	it("reserves one requested square while an upgrade changes source aspect ratio", async () => {
		const { container, rerender } = render(BuildingSprite, {
			building: { name: "Coop" },
			size: 128,
		});
		const frame = container.querySelector<HTMLElement>(".wrapper");
		expect(frame?.style.getPropertyValue("--size")).toBe("128px");
		expect((await sprite(container)).style.getPropertyValue("--scale")).toBe(
			String(128 / 112),
		);
		await rerender({ building: { name: "Silo" }, size: 128 });
		expect(frame?.style.getPropertyValue("--size")).toBe("128px");
		expect((await sprite(container)).style.width).toBe("48px");
		expect((await sprite(container)).style.height).toBe("128px");
		expect(
			(await sprite(container)).style.getPropertyValue("--sprite"),
		).toContain("Silo.png");
	});

	it("keeps unknown buildings in the same bounded thumbnail without requesting an invented asset", async () => {
		const { container, findByTitle } = render(BuildingSprite, {
			building: { name: "Modded tower" },
			size: 48,
		});
		expect(
			container
				.querySelector<HTMLElement>(".wrapper")
				?.style.getPropertyValue("--size"),
		).toBe("48px");
		expect((await findByTitle("Preview unavailable")).textContent).toBe("?");
		expect(container.querySelector(".item")).toBeNull();
	});
});

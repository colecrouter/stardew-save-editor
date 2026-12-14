import { fireEvent, render } from "@testing-library/svelte";
import { describe, expect, it } from "vitest";

import { itemMetadataResource } from "$lib/editor/inventory/item-metadata.svelte.ts";
import { giftTastesResource } from "$lib/editor/relationships/gift-tastes.svelte.ts";

import { buildingConstructionCost } from "../../src/lib/editor/farm/building-costs";
import { buildingGuidanceResource } from "../../src/lib/editor/farm/building-guidance.svelte.ts";
import {
	relationshipGifts as projectGifts,
	relationshipMatches,
} from "../../src/lib/editor/relationships/relationship-gifts";
import RelationshipGifts from "../../src/lib/editor/relationships/RelationshipGifts.svelte";
import { requireDefined } from "../helpers/assertions.ts";

const [catalog, giftFixture] = await Promise.all([
	itemMetadataResource.promise,
	giftTastesResource.promise,
]);
const relationshipGifts = (name: string) =>
	projectGifts(name, catalog, giftFixture);

describe("catalog guidance in the editor", () => {
	it("retains villager exceptions and searches members of grouped gifts", () => {
		const names = (name: string) =>
			relationshipGifts(name).universalLoves.map((gift) => gift.name);
		expect(names("Abigail")).toContain("Prismatic Shard");
		expect(names("Haley")).not.toContain("Prismatic Shard");
		expect(names("Penny")).not.toContain("Rabbit's Foot");
		expect(names("Penny")).toContain("Stardrop Tea");
		expect(
			relationshipMatches("Penny", "  monster compendium  ", giftFixture),
		).toBe(true);
		expect(relationshipMatches("Abigail", "diamond", giftFixture)).toBe(false);
		expect(relationshipMatches("Modded villager", "modded")).toBe(true);
		expect(relationshipGifts("Another modded villager")).toBe(
			relationshipGifts("Modded villager"),
		);
		expect(relationshipGifts("Modded villager")).toEqual({
			loves: [],
			universalLoves: [],
		});
	});

	it("every fixture recommendation resolves against item metadata", () => {
		// Keep fixture sprite keys resolvable so the tests exercise real icons.
		for (const tastes of Object.values(giftFixture)) {
			for (const gift of [...tastes.loves, ...tastes.universalLoves]) {
				expect(catalog.byName.has(gift.item), gift.item).toBe(true);
			}
		}
	});

	it("offers labeled, keyboard-focusable icons without saved item instances", async () => {
		const page = render(RelationshipGifts, { name: "Abigail" });
		expect(await page.findByText("Loves:")).toBeTruthy();
		expect(page.getByText("Universal loves:")).toBeTruthy();
		const amethyst = page.getByRole("img", {
			name: "Amethyst",
		});
		amethyst.focus();
		await fireEvent.focus(amethyst);
		expect(document.activeElement).toBe(amethyst);
		expect(amethyst.getAttribute("tabindex")).not.toBe("-1");
		page.unmount();
	});

	it("keeps construction costs informational and resolves material drawings", async () => {
		const guidance = await buildingGuidanceResource.promise;
		const shipping = buildingConstructionCost(
			requireDefined(guidance.get("Shipping Bin")),
			catalog,
		);
		expect(shipping?.gold).toBe(250);
		expect(
			shipping?.materials.map(({ name, amount }) => ({ name, amount })),
		).toEqual([{ name: "Wood", amount: 150 }]);
		expect(shipping?.materials.every((material) => material.visual)).toBe(true);
		expect(Object.isFrozen(shipping)).toBe(true);
		expect(guidance.get("Unknown mod building")).toBeUndefined();
		expect(
			buildingConstructionCost(
				requireDefined(guidance.get("Greenhouse")),
				catalog,
			).gold,
		).toBeUndefined();
	});
});

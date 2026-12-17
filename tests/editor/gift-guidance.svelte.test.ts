import { fireEvent, render } from "@testing-library/svelte";
import { describe, expect, it } from "vitest";

import { itemMetadataResource } from "$lib/editor/inventory/item-metadata.ts";
import { giftTastesResource } from "$lib/editor/relationships/gift-tastes.ts";

import { buildingConstructionCost } from "../../src/lib/editor/farm/building-costs";
import { buildingGuidanceResource } from "../../src/lib/editor/farm/building-guidance.ts";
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
	it("matches grouped gifts and villager names and leaves unknown tastes empty", () => {
		// Search must match a member of the grouped recommendation even when
		// that item is neither the group label nor its representative icon.
		expect(
			relationshipMatches("Penny", "  book of mysteries  ", giftFixture),
		).toBe(true);
		expect(relationshipMatches("Abigail", "diamond", giftFixture)).toBe(false);
		expect(relationshipMatches("Modded villager", "modded")).toBe(true);
		expect(relationshipGifts("Modded villager")).toEqual({
			loves: [],
			universalLoves: [],
		});
	});

	it("offers labeled, keyboard-focusable icons without saved item instances", async () => {
		const page = render(RelationshipGifts, {
			name: "Abigail",
			catalog,
			tastes: giftFixture,
		});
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

	it("projects reference prices and resolves a material drawing", async () => {
		const guidance = await buildingGuidanceResource.promise;
		const shipping = buildingConstructionCost(
			requireDefined(guidance.get("Shipping Bin")),
			catalog,
		);
		expect(shipping.gold).toBe(250);
		expect(
			shipping.materials.map(({ name, amount }) => ({ name, amount })),
		).toEqual([{ name: "Wood", amount: 150 }]);
		expect(shipping.materials[0]?.visual).toBeDefined();
		expect(
			buildingConstructionCost(
				requireDefined(guidance.get("Greenhouse")),
				catalog,
			).gold,
		).toBeUndefined();
	});
});

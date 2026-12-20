import { describe, expect, it } from "vitest";

import {
	discoverPlacedChests,
	objectStorage,
	writeChestSlots,
} from "../../src/lib/editor/storage/chest-storage";
import { documentFixture } from "../helpers/fixtures/document.ts";

const item = (name = "Parsnip") => ({
	$type: "StardewValley.Object" as const,
	name,
	itemId: "24",
	stack: 2,
	opaque: "007",
});
const chest = (fields: Record<string, unknown> = {}) => ({
	$type: "StardewValley.Objects.Chest",
	name: "Chest",
	items: [],
	...fields,
});
const placed = (raw: unknown, x = 3) => ({
	key: { X: x, Y: 9 },
	value: raw,
});
function fixture(locations: unknown) {
	const document = documentFixture();
	Object.assign(document.SaveGame, {
		locations: Array.isArray(locations) ? locations : [locations],
	});
	return document;
}
const required = <A>(value: A | undefined): A => {
	if (value === undefined) throw Error("Missing fixture chest");
	return value;
};

describe("placed chest storage", () => {
	// The decoded model represents either XML nil spelling as null.
	it("recognizes a null global ID as local storage without rewriting it", () => {
		const document = fixture({
			name: "Farm",
			objects: [
				placed(
					chest({
						globalInventoryId: null,
						items: [item()],
					}),
				),
			],
		});
		const before = structuredClone(document);
		const found = required(discoverPlacedChests(document)[0]);
		expect(found.supported).toBe(true);
		expect(found.slots[0]).toEqual(item());
		expect(document).toEqual(before);
	});
	it("projects singleton locations and objects without materializing virtual empty slots", () => {
		const document = fixture({
			name: "Farm",
			objects: [placed(chest())],
		});
		const original = structuredClone(document);
		const found = required(discoverPlacedChests(document)[0]);
		expect(found).toMatchObject({
			id: "chest:locations.0.objects.0",
			label: "Farm - Chest (3, 9)",
			capacity: 36,
			supported: true,
			serializedLength: 0,
		});
		expect(found.slots).toHaveLength(36);
		expect(document).toEqual(original);
	});

	it("discovers interiors, fridges, machine-held and building storage while retaining placed owner paths", () => {
		const document = fixture([
			{
				$type: "StardewValley.Locations.FarmHouse",
				name: "Farm",
				fridge: chest(),
				buildings: [
					{
						buildingType: "Shed",
						buildingChests: [chest()],
						indoors: {
							name: "Shed",
							objects: [
								placed(
									chest({ itemId: "BigStoneChest", name: "Big Stone Chest" }),
								),
								placed({
									$type: "StardewValley.Object" as const,
									heldObject: chest(),
									Chest: chest(),
								}),
							],
						},
					},
				],
			},
		]);
		const before = structuredClone(document);
		const found = discoverPlacedChests(document);
		// The old Chest wrapper remains untouched extension data, not a second
		// editable machine inventory alongside the generated heldObject field.
		expect(found.some((entry) => entry.id.endsWith(".Chest"))).toBe(false);
		expect(document).toEqual(before);
		expect(found).toHaveLength(4);
		expect(found.map((candidateChest) => candidateChest.source).sort()).toEqual(
			["building", "chest", "fridge", "machine"],
		);
		expect(
			found.find((candidateChest) => candidateChest.capacity === 70),
		).toMatchObject({
			id: "chest:locations.0.buildings.0.indoors.objects.0",
			location: "Farm / Shed / Shed",
			capacity: 70,
		});
	});

	it("discovers both chest owners while the map uses the primary chest", () => {
		const nested = chest({ items: [item()] });
		const primary = {
			...chest({ heldObject: nested }),
			$type: "StardewValley.Objects.Chest" as const,
		};
		const document = fixture([
			{ $type: "StardewValley.Farm", name: "Farm", objects: [placed(primary)] },
		]);
		const owners = discoverPlacedChests(document);
		expect(owners.map(({ id }) => id)).toEqual([
			"chest:locations.0.objects.0",
			"chest:locations.0.objects.0.heldObject",
		]);
		expect(
			discoverPlacedChests(document, "chest:locations.0.objects.0.heldObject"),
		).toEqual([owners[1]]);
		expect(objectStorage(primary)?.suffix).toBe("");
	});

	it.each([
		{ specialChestType: "JunimoChest" },
		{ globalInventoryId: ["shared"] },
		{ globalInventoryId: 123 },
		{ globalInventoryId: [{ "@_xsi:nil": false }] },
		{ globalInventoryId: [{ "@_xsi:nil": "false" }] },
		{ globalInventoryId: [{ "@_xsi:nil": "true", opaque: "keep" }] },
		{ globalInventoryId: { string: null, opaque: "keep" } },
		{
			specialChestType: "JunimoChest",
			globalInventoryId: [null],
		},
		{ specialChestType: "mod.unknown" },
	])("keeps unsupported storage visible and read-only: %j", (fields) => {
		const document = fixture({
			name: "Farm",
			objects: [placed(chest(fields))],
		});
		const original = structuredClone(document);
		const found = required(discoverPlacedChests(document)[0]);
		expect(found.supported).toBe(false);
		expect(found.reason).toBeTruthy();
		expect(found.slots).toEqual([]);
		expect(() => writeChestSlots(found, [item()])).toThrow(
			"Unsupported chest inventory",
		);
		expect(document).toEqual(original);
	});

	it("preserves singleton item nodes and opaque container members for explicit replacement", () => {
		const originalItem = item();
		const document = fixture({
			name: "Farm",
			objects: [
				placed(
					chest({
						items: [originalItem],
						testMetadataitems: { opaque: { flag: "007" } },
					}),
				),
			],
		});
		const found = required(discoverPlacedChests(document)[0]);
		expect(found.slots[0]).toBe(originalItem);
		const slots = [...found.slots];
		slots[0] = item("Potato");
		writeChestSlots(found, slots);
		expect(found.container.items).toEqual([item("Potato")]);
		expect(found.container["testMetadataitems"]).toEqual({
			opaque: { flag: "007" },
		});
		slots[0] = null;
		writeChestSlots(found, slots);
		expect(found.container.items).toEqual([]);
	});

	it("trims trailing nils while preserving interior positions and opaque records", () => {
		const document = fixture({
			name: "Farm",
			objects: [
				placed(
					chest({
						items: [item(), null, item("Potato")],
					}),
				),
			],
		});
		const found = required(discoverPlacedChests(document)[0]);
		const slots = [...found.slots];
		slots[0] = null;
		slots[12] = {
			$type: "$unknown",
			$xmlType: { name: "ModItem", namespace: "" },
			opaque: [false, "007"],
			name: "Modded",
		};
		writeChestSlots(found, slots);
		expect(found.container.items).toEqual([
			null,
			null,
			item("Potato"),
			...Array<null>(9).fill(null),
			{
				$type: "$unknown",
				$xmlType: { name: "ModItem", namespace: "" },
				opaque: [false, "007"],
				name: "Modded",
			},
		]);
	});

	it("retains imported overflow without reducing addressable slots", () => {
		const document = fixture({
			name: "Farm",
			objects: [
				placed(
					chest({
						items: Array.from({ length: 41 }, (_, index) =>
							item(String(index)),
						),
					}),
				),
			],
		});
		const found = required(discoverPlacedChests(document)[0]);
		expect(found.capacity).toBe(41);
		expect(found.slots).toHaveLength(41);
	});
});

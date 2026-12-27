import { it } from "@effect/vitest";
import { Effect } from "effect";
import { describe, expect, vi } from "vitest";

import {
	type AppearanceChange,
	appearanceStyle,
	readAppearances as readSavedAppearances,
	setAppearance,
} from "../../src/lib/editor/appearance/appearance-operations.ts";
import { appearanceLayers as projectAppearance } from "../../src/lib/editor/appearance/appearance-preview.ts";
import { farmerAppearanceResource } from "../../src/lib/editor/appearance/farmer-appearance.ts";
import { itemMetadataResource } from "../../src/lib/editor/inventory/item-metadata.ts";
import type { Farmer } from "../../src/lib/editor/session/domain.ts";
import { makeHistorySession } from "../../src/lib/editor/session/history.ts";
import { packRgba } from "../../src/lib/shared/color.ts";
import {
	documentFixture,
	malformedFixture,
} from "../helpers/fixtures/document.ts";
import { testItemMetadata } from "../helpers/item-metadata.ts";

const farmerAppearance = await farmerAppearanceResource.promise;
const maxFarmerAccessory = farmerAppearance.maxAccessory;
const metadata = await itemMetadataResource.promise;
const appearanceLayers = (farmer: Parameters<typeof projectAppearance>[0]) =>
	projectAppearance(farmer, metadata, farmerAppearance);

// Compose the same independent projections used by the style controls and portrait.
const readAppearances = (
	document: Parameters<typeof readSavedAppearances>[0],
	items: typeof metadata,
) =>
	readSavedAppearances(document).map((view) => ({
		...view,
		numbers: appearanceStyle(view, farmerAppearance),
		preview: projectAppearance(view.portrait, items, farmerAppearance),
	}));

function fixture() {
	const document = documentFixture();
	Object.assign(document.SaveGame.player, {
		gender: "Female",
		Gender: "Female",
		skin: 2,
		hair: 100,
		accessory: -1,
		favoriteThing: "Stars",
		hairstyleColor: {
			R: 10,
			G: 20,
			B: 30,
			A: 120,
			PackedValue: packRgba(10, 20, 30, 120),
			opaque: "keep",
		},
		newEyeColor: {
			R: 1,
			G: 2,
			B: 3,
			A: 255,
			PackedValue: packRgba(1, 2, 3, 255),
		},
		shirtItem: null,
		pantsItem: null,
	});
	return document;
}

describe("appearance operations", () => {
	it("projects sheet-two hair and preview without changing save data", () => {
		const document = fixture(),
			before = structuredClone(document);
		const view = readAppearances(document, testItemMetadata)[0];
		expect(view?.numbers.find((field) => field.key === "hair")?.value).toBe(56);
		expect(
			view?.preview.layers.some(
				(layer) =>
					layer.part === "hair" && layer.sheet.endsWith("hairstyles2.png"),
			),
		).toBe(true);
		expect(view?.preview.layers.some((layer) => layer.part === "shirt")).toBe(
			true,
		);
		expect(document).toEqual(before);
	});
	it("projects plain drawing instructions without exposing saved appearance records", () => {
		const document = fixture();
		const savedColor = { R: 10, G: 20, B: 30, A: 120 };
		Object.assign(document.SaveGame.player, { hairstyleColor: savedColor });
		const preview = readAppearances(document, testItemMetadata)[0]?.preview;
		if (!preview) throw new Error("Missing appearance preview");
		const before = structuredClone(preview);
		// A domain view owns its drawing instructions. Changing an imported color
		// afterwards cannot alter the already projected tint or reveal equipment DTOs.
		savedColor.R = 250;
		expect(preview).toEqual(before);
		expect(preview.layers.find((layer) => layer.part === "hair")?.tint).toEqual(
			[10, 20, 30, 120],
		);
		expect(Object.keys(preview).sort()).toEqual(["gender", "layers", "notice"]);
	});
	it("keeps unknown equipment read-only and gives a preview notice", () => {
		const document = fixture();
		Object.assign(document.SaveGame.player, {
			shirtItem: {
				$type: "StardewValley.Objects.Clothing",
				itemId: "mod.UnknownShirt",
				name: "Unknown shirt",
			},
		});
		const before = structuredClone(document),
			view = readAppearances(document, testItemMetadata)[0];
		expect(view?.preview.notice).toMatch(/imported equipment/);
		expect(document).toEqual(before);
	});
	it.effect("allows an explicitly empty favorite thing", () =>
		Effect.gen(function* () {
			const session = yield* makeHistorySession(fixture());
			yield* session.transact(
				setAppearance({ farmerId: "1", kind: "favorite", value: "" }),
			);
			expect(
				readAppearances((yield* session.snapshot).document, testItemMetadata)[0]
					?.texts.favorite.value,
			).toBe("");
		}),
	);
	it.effect(
		"coordinates gender mirrors and hair representation with exact Undo/Redo",
		() =>
			Effect.gen(function* () {
				const document = fixture(),
					before = structuredClone(document),
					session = yield* makeHistorySession(document);
				yield* session.transact(
					Effect.gen(function* () {
						yield* setAppearance({
							farmerId: "1",
							kind: "gender",
							value: "Male",
						});
						yield* setAppearance({ farmerId: "1", kind: "hair", value: 73 });
					}),
				);
				const after = yield* session.snapshot;
				expect(after.document.SaveGame.player).toMatchObject({
					gender: "Male",
					Gender: "Male",
					hair: 117,
				});
				expect(after.entries).toHaveLength(1);
				yield* session.undo;
				expect((yield* session.snapshot).document).toEqual(before);
				yield* session.redo;
				expect((yield* session.snapshot).document).toEqual(after.document);
			}),
	);
	it.effect("uses the exported accessory limit for edits and drawing", () =>
		Effect.gen(function* () {
			const session = yield* makeHistorySession(fixture());
			// The last selectable ID is editable. The next atlas slot can still
			// be projected for an old import, but it cannot be assigned by the picker.
			yield* session.transact(
				setAppearance({
					farmerId: "1",
					kind: "accessory",
					value: maxFarmerAccessory,
				}),
			);
			const before = yield* session.snapshot;
			const view = readAppearances(before.document, testItemMetadata)[0];
			expect(
				view?.numbers.find((field) => field.key === "accessory")?.max,
			).toBe(maxFarmerAccessory);
			expect(
				view?.preview.layers.some((layer) => layer.part === "accessory"),
			).toBe(true);
			const rejected = yield* session
				.transact(
					setAppearance({
						farmerId: "1",
						kind: "accessory",
						value: maxFarmerAccessory + 1,
					}),
				)
				.pipe(Effect.result);
			expect(rejected._tag).toBe("Failure");
			expect((yield* session.snapshot).document).toEqual(before.document);
		}),
	);
	it.effect(
		"preserves alpha, opaque color members and unrelated equipment",
		() =>
			Effect.gen(function* () {
				const document = fixture(),
					before = structuredClone(document),
					session = yield* makeHistorySession(document);
				yield* session.transact(
					setAppearance({
						farmerId: "1",
						kind: "hair-color",
						value: "#ff0080",
					}),
				);
				expect(
					(yield* session.snapshot).document.SaveGame.player,
				).toMatchObject({
					hairstyleColor: {
						R: 255,
						G: 0,
						B: 128,
						A: 120,
						opaque: "keep",
						PackedValue: packRgba(255, 0, 128, 120),
					},
				});
				expect(
					(yield* session.snapshot).document.SaveGame.player.items,
				).toEqual(before.SaveGame.player.items);
			}),
	);
	it.effect("rejects invalid and inherited requests without publication", () =>
		Effect.gen(function* () {
			const document = fixture(),
				session = yield* makeHistorySession(document);
			// Runtime boundaries receive unknown JavaScript inputs despite typed callers.
			const requests: unknown[] = [
				{ farmerId: "1", kind: "gender", value: "bad" },
				{ farmerId: "1", kind: "hair", value: 74 },
				{ farmerId: "1", kind: "skin", value: NaN },
				{ farmerId: "1", kind: "name", value: "" },
				Object.create({ farmerId: "1", kind: "name", value: "Other" }),
			];
			for (const request of requests) {
				const outcome = yield* Effect.result(
					session.transact(
						setAppearance(malformedFixture<AppearanceChange>(request)),
					),
				);
				expect(outcome._tag).toBe("Failure");
			}
			expect((yield* session.snapshot).document).toEqual(document);
			expect((yield* session.snapshot).entries).toHaveLength(0);
		}),
	);
	it.effect(
		"keeps malformed values independently read-only and custom imported indices preserved",
		() =>
			Effect.gen(function* () {
				const document = fixture();
				Object.assign(document.SaveGame.player, {
					skin: 99,
					hair: 300,
					newEyeColor: { R: "bad", G: 1, B: 2, A: 255 },
				});
				const view = readAppearances(document, testItemMetadata)[0];
				expect(view?.numbers.find((field) => field.key === "skin")?.value).toBe(
					99,
				);
				expect(
					view?.colors.find((field) => field.key === "eye-color")?.available,
				).toBe(false);
				const session = yield* makeHistorySession(document);
				yield* session.transact(
					setAppearance({ farmerId: "1", kind: "favorite", value: "Moon" }),
				);
				expect(
					(yield* session.snapshot).document.SaveGame.player,
				).toMatchObject({
					skin: 99,
					hair: 300,
					newEyeColor: { R: "bad", G: 1, B: 2, A: 255 },
				});
				const failure = yield* Effect.result(
					session.transact(
						setAppearance({
							farmerId: "1",
							kind: "eye-color",
							value: "#ffffff",
						}),
					),
				);
				expect(failure._tag).toBe("Failure");
			}),
	);
	it.effect(
		"captures the requested farmer and rejects ambiguous identities",
		() =>
			Effect.gen(function* () {
				const document = fixture(),
					guest = document.SaveGame.farmhands[0];
				if (guest == null || guest["length"] === 0)
					throw new Error("Missing guest");
				Object.assign(guest, { favoriteThing: "Guest favorite" });
				const session = yield* makeHistorySession(document);
				yield* session.transact(
					setAppearance({ farmerId: "2", kind: "favorite", value: "Rain" }),
				);
				expect(
					(yield* session.snapshot).document.SaveGame.player,
				).toMatchObject({
					favoriteThing: "Stars",
				});
				expect(
					readAppearances(
						(yield* session.snapshot).document,
						testItemMetadata,
					).find((view) => view.farmerId === "2")?.texts.favorite.value,
				).toBe("Rain");
				guest.UniqueMultiplayerID = 1n;
				const ambiguous = yield* makeHistorySession(document);
				const result = yield* Effect.result(
					ambiguous.transact(
						setAppearance({ farmerId: "1", kind: "name", value: "Changed" }),
					),
				);
				expect(result._tag).toBe("Failure");
			}),
	);
});

// The game draws a complete standing frame from each 192×688 pants block;
// inventory icons live below the animation and must never replace the legs.
it("previews standing pants frames for both body types instead of inventory icons", () => {
	for (const [gender, column] of [
		["Male", 0],
		["Female", 96],
	] as const) {
		const { layers } = appearanceLayers({
			gender,
			skin: 0,
			hair: 0,
			accessory: -1,
		});
		expect(layers.find((layer) => layer.part === "pants")).toMatchObject({
			sheet: "/assets/pants.png",
			x: 768 + column,
			y: 688,
			width: 16,
			height: 32,
			top: 0,
		});
		expect(layers.find((layer) => layer.part === "shirt")).toMatchObject({
			x: 8 * (gender === "Male" ? 1 : 9),
			y: 32 * (gender === "Male" ? 13 : 2),
		});
	}
});

// The split body artwork stops above the feet. Missing equipment must therefore
// preserve footwear geometry without constructing or writing a replacement item.
it("keeps complete feet for omitted and nil boots on both body types", () => {
	for (const gender of ["Male", "Female"] as const) {
		for (const boots of [undefined, null]) {
			const raw = {
				gender,
				skin: 0,
				hair: 0,
				accessory: -1,
				shoes: "7",
				// Preserve omission as a distinct saved representation from explicit nil.
				...(boots === undefined ? {} : { boots }),
			};
			const before = structuredClone(raw);
			const layers = appearanceLayers(raw).layers.filter(
				(layer) => layer.part === "boots",
			);
			expect(layers).toHaveLength(4);
			expect(layers.map((layer) => layer.x)).toEqual([48, 32, 16, 0]);
			expect(
				layers.every(
					(layer) =>
						layer.sheet === `/assets/${gender.toLowerCase()}_farmer_boots.png`,
				),
			).toBe(true);
			expect(layers.map((layer) => layer.tint)).toEqual(
				farmerAppearance.shoeColors[7],
			);
			expect(raw).toEqual(before);
		}
	}
});

it("uses default feet without a supported saved palette and preserves equipped boot colors", () => {
	const base = { gender: "Male", skin: 0, hair: 0, accessory: -1 };
	const primary = (raw: Farmer) =>
		appearanceLayers(raw).layers.find(
			(layer) => layer.part === "boots" && layer.x === 0,
		)?.tint;
	const expected = (index: number) => farmerAppearance.shoeColors[index]?.[3];
	expect(primary(base)).toEqual(expected(2));
	for (const shoes of ["custom:7", "-1"])
		expect(primary({ ...base, shoes })).toEqual(expected(12));
	expect(primary({ ...base, shoes: "9999" })).toEqual(
		expected(farmerAppearance.shoeColors.length - 1),
	);
	expect(
		primary({ ...base, shoes: "Characters\\Farmer\\shoeColors:7" }),
	).toEqual(expected(7));
	const equipped = {
		...base,
		shoes: "2",
		boots: {
			$type: "StardewValley.Objects.Boots",
			name: "Sneakers",
			itemId: "504",
			indexInColorSheet: 7,
		},
	} satisfies Farmer;
	expect(primary(equipped)).toEqual(expected(7));
	// The codec rejects malformed known fields. Use an unresolved catalog ID to
	// exercise the display fallback with an actual decoded equipment shape.
	const unresolved = {
		...base,
		boots: { name: "Mod boots", itemId: "mod.UnknownBoots" },
	};
	expect(appearanceLayers(unresolved).notice).toMatch(
		/equipment cannot be previewed/,
	);
	expect(primary(unresolved)).toEqual(expected(2));
	expect(
		appearanceLayers({
			...unresolved,
			shoes: "Mods\\Palette:4",
		}).bootPalette,
	).toEqual({ sheet: "/assets/Mods/Palette.png", row: 4 });
});

// Display overrides are saved separately from clothing items. The standing
// renderer uses the override ID and opaque pants tint, even with an empty slot.
it("uses saved clothing overrides and their own color rules", () => {
	const { layers } = appearanceLayers({
		gender: "Male",
		skin: 0,
		pants: "1",
		shirt: "1209",
		pantsColor: { R: 10, G: 20, B: 30, A: 100 },
	});
	expect(layers.find((layer) => layer.part === "pants")).toMatchObject({
		x: 192,
		y: 0,
		tint: [10, 20, 30, 255],
	});
	expect(layers.find((layer) => layer.part === "shirt-dye")).toMatchObject({
		x: 136,
		y: 416,
		tint: [255, 0, 0, 255],
	});
});

// The same hairstyle can show its full frame, a covered variant, or no frame
// depending on the hat. Glasses remain untinted above the surviving hair.
it("uses hat hair modes and orders an untinted accessory above hair", () => {
	const farmer = {
		gender: "Male",
		skin: 0,
		hair: 101,
		accessory: 10,
		hairstyleColor: { R: 10, G: 20, B: 30, A: 255 },
	};
	const full = appearanceLayers(farmer).layers;
	expect(full.find((layer) => layer.part === "hair")).toMatchObject({
		x: 16,
		y: 0,
	});
	const covered = appearanceLayers({
		...farmer,
		hat: { name: "Cowboy Hat", hairDrawType: 1 },
	}).layers;
	const hairIndex = covered.findIndex((layer) => layer.part === "hair");
	expect(covered[hairIndex]).toMatchObject({ x: 32, y: 256 });
	expect(covered[hairIndex + 1]?.part).toBe("accessory");
	expect(covered[hairIndex + 1]?.tint).toBeUndefined();
	const hidden = appearanceLayers({
		...farmer,
		hat: { name: "Wearable Dwarf Helm" },
	}).layers;
	expect(hidden.some((layer) => layer.part === "hat")).toBe(true);
	expect(hidden.some((layer) => layer.part === "hair")).toBe(false);
});

it.effect(
	"keeps identity edits independent of the style catalog and rejects style writes on load failure",
	() =>
		Effect.gen(function* () {
			const request = vi
				.spyOn(farmerAppearanceResource, "promise", "get")
				.mockImplementation(() =>
					Promise.reject(new Error("Fixture unavailable")),
				);
			try {
				const session = yield* makeHistorySession(fixture());
				yield* session.transact(
					setAppearance({ farmerId: "1", kind: "name", value: "Updated" }),
				);
				expect(request).not.toHaveBeenCalled();

				// A style edit needs current picker bounds before publishing a write.
				const before = yield* session.snapshot;
				const failure = yield* session
					.transact(setAppearance({ farmerId: "1", kind: "hair", value: 1 }))
					.pipe(Effect.flip);
				expect(failure.message).toBe(
					"Farmer appearance data could not be loaded.",
				);
				const after = yield* session.snapshot;
				expect(after.document).toEqual(before.document);
				expect(after.entries).toEqual(before.entries);
			} finally {
				request.mockRestore();
			}
		}),
);

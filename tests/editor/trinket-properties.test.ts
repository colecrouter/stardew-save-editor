import { it } from "@effect/vitest";
import { Effect, Exit, Fiber, Result } from "effect";
import { describe, expect } from "vitest";

import type { InventoryValue } from "../../src/lib/editor/inventory/inventory-values.ts";
import {
	prepareTrinketPropertyChange,
	readTrinketProperties,
	type TrinketPropertyChange,
} from "../../src/lib/editor/inventory/trinket-properties";
import {
	createRandom,
	rollTrinket,
	statSaveFields,
	type TrinketKind,
	type TrinketRollContext,
} from "../../src/lib/editor/inventory/TrinketStats";
import { requireNumber } from "../helpers/assertions.ts";
import { malformedFixture } from "../helpers/fixtures/document.ts";

const ctx = {
	useLegacyRandom: false,
	totalMoneyEarned: 3000000,
} satisfies TrinketRollContext;
const rawItem = (kind: TrinketKind, generationSeed = 0) => ({
	$type: "StardewValley.Objects.Trinkets.Trinket" as const,
	itemId: kind,
	generationSeed,
	customModData: { opaque: "007" },
});
const request = <P extends TrinketPropertyChange["property"]>(
	property: P,
	value: Extract<TrinketPropertyChange, { property: P }>["value"],
) =>
	malformedFixture<Extract<TrinketPropertyChange, { property: P }>>({
		ownerId: "1",
		entityId: "item:1",
		property,
		value,
	});
const prepare = (
	raw: InventoryValue,
	change: TrinketPropertyChange,
	context: TrinketRollContext = ctx,
) => prepareTrinketPropertyChange(raw, change, context);

describe("proxy-free trinket property policy", () => {
	it("derives each supported family's controls from its existing seed without modifying saved data", () => {
		for (const kind of [
			"FairyBox",
			"ParrotEgg",
			"IceRod",
			"IridiumSpur",
			"MagicQuiver",
			"FrogEgg",
		] as const) {
			const raw = Object.freeze(rawItem(kind));
			const before = structuredClone(raw);
			expect(readTrinketProperties(raw, ctx).length).toBeGreaterThan(0);
			expect(raw).toEqual(before);
		}
		for (const raw of [
			undefined,
			{
				$type: "StardewValley.Objects.Trinkets.Trinket" as const,
				itemId: "FairyBox",
			},
			{ ...rawItem("FairyBox"), generationSeed: -1 },
			{ ...rawItem("FairyBox"), itemId: "ModdedTrinket" },
		]) {
			expect(readTrinketProperties(raw, ctx)).toEqual([]);
		}
	});

	it.effect.each([false, true])(
		"selects a seed that the game rolls into the requested level (legacy=%s)",
		(useLegacyRandom) =>
			Effect.gen(function* () {
				const context = { ...ctx, useLegacyRandom };
				const raw = rawItem("FairyBox", 751922);
				const original = structuredClone(raw);
				const current = rollTrinket(
					"FairyBox",
					createRandom(raw.generationSeed, useLegacyRandom),
					context,
				);
				if (current.kind !== "FairyBox") throw Error("Expected Fairy Box");
				const level = current.level === 5 ? 4 : 5;
				const patch = yield* prepare(
					raw,
					request("trinket:level", level),
					context,
				);
				expect(
					rollTrinket(
						"FairyBox",
						createRandom(
							requireNumber(patch["generationSeed"]),
							useLegacyRandom,
						),
						context,
					),
				).toMatchObject({ level });
				expect(patch.descriptionSubstitutionTemplates).toEqual([String(level)]);
				expect(Object.keys(patch).sort()).toEqual([
					"descriptionSubstitutionTemplates",
					"generationSeed",
				]);
				expect(raw).toEqual(original);
			}),
	);

	it.effect("does not reseed or refresh templates for a no-op", () =>
		Effect.gen(function* () {
			const raw = {
				...rawItem("FairyBox"),
				descriptionSubstitutionTemplates: ["custom template"],
			};
			const field = readTrinketProperties(raw, ctx)[0];
			if (!field || typeof field.value !== "number")
				throw Error("Expected numeric level");
			expect(
				yield* prepare(raw, request("trinket:level", field.value)),
			).toEqual({});
			expect(raw.descriptionSubstitutionTemplates).toEqual(["custom template"]);
			const quiver = rawItem("MagicQuiver", 1);
			const type = readTrinketProperties(quiver, ctx).find(
				(candidateField) => candidateField.property === "trinket:type",
			)?.value;
			if (
				type !== "normal" &&
				type !== "rapid" &&
				type !== "heavy" &&
				type !== "perfect"
			)
				throw Error("Expected quiver type");
			expect(yield* prepare(quiver, request("trinket:type", type))).toEqual({});
		}),
	);

	it.effect(
		"validates the current owner's Parrot cap rather than clamping an invalid request",
		() =>
			Effect.gen(function* () {
				const raw = rawItem("ParrotEgg");
				const low = { ...ctx, totalMoneyEarned: 0 };
				expect(readTrinketProperties(raw, low)[0]).toMatchObject({
					min: 1,
					max: 1,
					value: 1,
				});
				const rejected = yield* Effect.result(
					prepareTrinketPropertyChange(raw, request("trinket:level", 2), low),
				);
				expect(Result.isFailure(rejected)).toBe(true);
				const patch = yield* prepare(raw, request("trinket:level", 4));
				expect(
					rollTrinket(
						"ParrotEgg",
						createRandom(requireNumber(patch["generationSeed"]), false),
						ctx,
					),
				).toMatchObject({ level: 4 });
			}),
	);

	it.effect(
		"coordinates a quiver type change and mirrors the actual roll's name/templates",
		() =>
			Effect.gen(function* () {
				const raw = rawItem("MagicQuiver", 1);
				const patch = yield* prepare(raw, request("trinket:type", "perfect"));
				const rolled = rollTrinket(
					"MagicQuiver",
					createRandom(requireNumber(patch["generationSeed"]), false),
					ctx,
				);
				expect(rolled).toMatchObject({
					type: "perfect",
					minDamage: 30,
					maxDamage: 35,
					delay: 0.9,
				});
				const fields = statSaveFields(rolled);
				expect(patch.descriptionSubstitutionTemplates).toEqual(
					fields.templates?.map(String),
				);
				expect(patch.displayNameOverrideTemplate).toEqual(fields.displayName);
			}),
	);

	it.effect(
		"changes Frog color through its seed without adding unrelated description templates",
		() =>
			Effect.gen(function* () {
				const raw = rawItem("FrogEgg");
				const field = readTrinketProperties(raw, ctx)[0];
				const variant = field?.value === 7 ? 6 : 7;
				const patch = yield* prepare(raw, request("trinket:variant", variant));
				expect(
					rollTrinket(
						"FrogEgg",
						createRandom(requireNumber(patch["generationSeed"]), false),
						ctx,
					),
				).toMatchObject({ variant });
				expect(patch).not.toHaveProperty("descriptionSubstitutionTemplates");
				expect(patch["displayNameOverrideTemplate"]).toBeTruthy();
			}),
	);

	it.effect(
		"uses the actual Ice Rod perfect flag when changing a rolled field",
		() =>
			Effect.gen(function* () {
				const raw = rawItem("IceRod");
				const patch = yield* prepare(raw, request("trinket:interval", 3.3));
				const rolled = rollTrinket(
					"IceRod",
					createRandom(requireNumber(patch["generationSeed"]), false),
					ctx,
				);
				expect(rolled).toMatchObject({ interval: 3.3, perfect: false });
				expect(patch.displayNameOverrideTemplate).toEqual(null);
			}),
	);

	it.effect(
		"allows a rare seed search to be interrupted between bounded batches",
		() =>
			Effect.gen(function* () {
				// This heavy-quiver roll needs 1,329 candidates for damage 38 while keeping
				// its 1.9-second delay, ensuring a started search reaches a batch boundary.
				const raw = rawItem("MagicQuiver", 22);
				const before = structuredClone(raw);
				const exit = yield* Effect.gen(function* () {
					const fiber = yield* Effect.forkChild(
						prepareTrinketPropertyChange(
							raw,
							request("trinket:minDamage", 38),
							ctx,
						),
						{ startImmediately: true },
					);
					yield* Fiber.interrupt(fiber);
					return yield* Fiber.await(fiber);
				});
				expect(Exit.hasInterrupts(exit)).toBe(true);
				expect(raw).toEqual(before);
			}),
	);

	it.effect(
		"rejects invalid ranges, incompatible fields and unknown/missing seeds without mutating them",
		() =>
			Effect.gen(function* () {
				for (const [raw, change] of [
					[rawItem("FairyBox"), request("trinket:level", 0)],
					[rawItem("FairyBox"), request("trinket:freeze", 2)],
					[rawItem("IceRod"), request("trinket:interval", 3.33)],
					[rawItem("MagicQuiver"), request("trinket:minDamage", 999)],
					[rawItem("MagicQuiver", 1), request("trinket:delay", 0.65)],
					// A missing seed is an absent serialized field.
					[
						{
							$type: "StardewValley.Objects.Trinkets.Trinket",
							itemId: "FairyBox",
						},
						request("trinket:level", 2),
					],
				] as const) {
					const before = structuredClone(raw);
					const result = yield* Effect.result(
						prepareTrinketPropertyChange(raw, change, ctx),
					);
					expect(Result.isFailure(result)).toBe(true);
					expect(raw).toEqual(before);
				}
			}),
	);
});

it.effect(
	"roundtrips approved quiver templates and name mirrors through the production codec",
	() =>
		Effect.gen(function* () {
			const { exportDocument, parser } = yield* Effect.promise(
				() => import("../integration/helpers/codec.ts"),
			);
			const { documentFixture } = yield* Effect.promise(
				() => import("../helpers/fixtures/document.ts"),
			);
			const { makeHistorySession } = yield* Effect.promise(
				() => import("../../src/lib/editor/session/history.ts"),
			);
			const { setInventoryItemProperty } = yield* Effect.promise(
				() => import("../../src/lib/editor/inventory/inventory-operations.ts"),
			);
			const document = documentFixture();
			document.SaveGame.player.items = [rawItem("MagicQuiver", 1)];
			const session = yield* makeHistorySession(
				parser.parse(exportDocument(document)),
			);
			const before = yield* session.snapshot;
			const entityId = before.identities["1"]?.[0];
			if (entityId === undefined || entityId === "")
				throw Error("Missing fixture item handle");
			yield* session.transact(
				setInventoryItemProperty({
					...request("trinket:type", "perfect"),
					entityId,
				}),
			);
			const after = yield* session.snapshot;
			const item = after.document.SaveGame.player.items[0];
			if (item?.$type !== "StardewValley.Objects.Trinkets.Trinket")
				throw Error("Missing edited trinket");
			// Flat string templates and a scalar display mirror must remain loadable;
			// nested legacy wrappers previously looked correct in helper-only tests.
			expect(item.descriptionSubstitutionTemplates).toEqual([
				"0.9",
				"30",
				"35",
			]);
			const imported = parser.parse(exportDocument(after.document)).SaveGame
				.player.items[0];
			expect(imported).toEqual(item);
			yield* session.undo;
			expect((yield* session.snapshot).document).toEqual(before.document);
		}),
);

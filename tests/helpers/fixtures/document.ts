import type {
	HostFarmer,
	Item,
	KnownFields,
	ResolvedMutation,
	SaveDocument,
} from "../../../src/lib/editor/session/domain.ts";

// Use the generated farmer fields for overrides while keeping every fixture's
// default inventory independent.
export function farmerFixture(
	fields: Partial<KnownFields<HostFarmer>> = {},
): HostFarmer {
	return {
		UniqueMultiplayerID: 1n,
		$type: "StardewValley.Farmer",
		name: "Host",
		farmName: "Farm",
		money: 10,
		items: [
			{ $type: "StardewValley.Object", itemId: "388", modData: [] },
			null,
			{ $type: "StardewValley.Object", name: "Secret Note #1" },
		],
		...fields,
	};
}

export type SyntheticDocument = SaveDocument & {
	SaveGame: { farmhands: HostFarmer[] };
};

// Default to a host and guest so shared-field and inventory rules get valid
// multiplayer identities. Callers can supply their own owned farmer records.
export function documentFixture({
	player = farmerFixture(),
	farmhands = [
		farmerFixture({
			UniqueMultiplayerID: 2n,
			name: "Guest",
			money: 20,
			items: [],
		}),
	],
}: { player?: HostFarmer; farmhands?: HostFarmer[] } = {}): SyntheticDocument {
	return { SaveGame: { player, farmhands } };
}

/** Minimal model fixture: the full editor also projects a calendar and world seed.
 * Domain-only tests can keep using documentFixture without unrelated world defaults. */
export function editorFixture(
	options?: Parameters<typeof documentFixture>[0],
): SyntheticDocument {
	const document = documentFixture(options);
	Object.assign(document.SaveGame, {
		gameVersion: "1.6.8",
		year: 1,
		currentSeason: "spring",
		dayOfMonth: 1,
		uniqueIDForThisGame: 1n,
	});
	// Export validation requires both base locations even when a UI scenario
	// does not edit the world. Keep their contents empty and explicit.
	document.SaveGame.locations = [
		{ $type: "StardewValley.Farm", name: "Farm" },
		{ $type: "StardewValley.Locations.FarmHouse", name: "FarmHouse" },
	];
	return document;
}
export function scenarios(document: SaveDocument): ResolvedMutation[] {
	const farmer = document.SaveGame.player;
	return [
		{
			type: "money",
			farmerId: String(farmer.UniqueMultiplayerID),
			value: 12345,
		},
		{ type: "farm-name", value: "Experiment Farm" },
		{
			type: "reorder",
			ownerId: String(farmer.UniqueMultiplayerID),
			order: farmer.items.map((_, i, all) => all.length - 1 - i),
		},
	];
}

// Malformed-import tests intentionally bypass the decoder to exercise defensive
// domain behavior. Keep that escape hatch explicit and local to test fixtures.
// oxlint-disable-next-line typescript/no-unnecessary-type-parameters -- Callers intentionally select the rejected type at this malformed-input boundary.
export function malformedFixture<T>(value: unknown): T {
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Deliberately invalid fixture data must bypass its declared decoded type to exercise rejection paths.
	return value as T;
}

// Catalog factories return a polymorphic item. Tests targeting equipment must
// establish its concrete type before assigning it to a concrete equipment slot.
export function catalogFixture<T extends Item["$type"]>(
	item: Item | undefined,
	type: T,
): Extract<Item, { $type: T }> {
	if (!item || item.$type !== type)
		throw Error(`Unexpected fixture item type: ${type}`);
	// TypeScript cannot relate a runtime discriminant comparison to Extract's
	// generic conditional type; the check above establishes that exact variant.
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- The checked discriminator establishes the requested catalog variant.
	return item as Extract<Item, { $type: T }>;
}

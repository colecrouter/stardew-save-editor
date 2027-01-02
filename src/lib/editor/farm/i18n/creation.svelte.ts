import type { FarmView } from "../farm-operations.ts";

// Match exact string IDs only. Numeric-looking mod IDs must not be coerced.
const layouts = $derived({
	"0": /* @wc-context: Farm layout */ "Standard",
	"1": "Riverland",
	"2": /* @wc-context: Farm layout */ "Forest",
	"3": "Hill-top",
	"4": "Wilderness",
	"5": "Four Corners",
	"6": /* @wc-context: Farm layout */ "Beach",
	MeadowlandsFarm: "Meadowlands",
} satisfies Record<string, string>);

export function layoutName(id: FarmView["creation"]["layout"]) {
	if (id === undefined) return "Custom (not recorded)";
	if (id === null) return "Custom (unsupported saved value)";
	const known: Record<string, string> = layouts;
	return Object.hasOwn(known, id)
		? known[id]
		: /* @wc-context: Custom farm layout */ `Custom (${id})`;
}

// Creation settings are reference values only. Missing data does not
// imply that a switch was disabled or that a custom map was replaced.
export function creationRows(source: FarmView["creation"]) {
	return [
		{
			label: "Farm type",
			value: layoutName(source.layout),
			reason:
				"The map layout is fixed. Changing it leaves buildings, crops and objects in invalid spots.",
		},
		{
			label: "Community Center bundles",
			value: "Not recorded",
			reason:
				"The save retains the selected bundles, not the original creation option.",
		},
		{
			label: "Guarantee Year 1 completable",
			value: source.guarantee ? "On" : "Off, or already used",
			reason:
				"The save keeps a Traveling Cart visit countdown; the game stops it after the guaranteed seed visit.",
		},
		{
			label: /* @wc-context: Farm wallet setting */ "Money",
			value: source.separate ? "Separate wallets" : "Shared",
			reason:
				"Change wallet mode with the ledger in the Mayor’s Manor so the game can split or merge the gold overnight.",
		},
		{
			label: "Random seed",
			value: source.seed ?? "Not recorded",
			reason:
				"The save’s folder and file use this number, and it seeds much of the game’s randomness.",
		},
		{
			label: "Legacy randomization",
			value: source.legacy ? "On" : "Off",
			reason:
				"Changing this recalculates rolled items and other random outcomes.",
		},
	];
}

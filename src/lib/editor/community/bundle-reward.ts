// The game’s standard reward decoder dereferences an item even when a type is
// unknown. Gate claimability to its known type tokens and signed 32-bit stacks.
const rewardKinds: Record<string, string> = {
	Furniture: "F",
	F: "F",
	Object: "O",
	O: "O",
	Ring: "R",
	R: "R",
	BigObject: "BO",
	BO: "BO",
	Boot: "B",
	B: "B",
	Weapon: "W",
	W: "W",
	Blueprint: "BL",
	BL: "BL",
	Hat: "H",
	H: "H",
	BigBlueprint: "BBL",
	BBl: "BBL",
	BBL: "BBL",
	C: "C",
};

// Convert.ToInt32 accepts a sign and surrounding whitespace for both the
// bundle index and reward count. Match the whole token and reject overflow.
export function bundleInteger(text: string | undefined) {
	// .NET integer whitespace is ASCII space and tab through carriage
	// return. JavaScript trim also accepts nonbreaking spaces, which throw.
	const token = text ?? "";
	if (!/^[ \t-\r]*[+-]?\d+[ \t-\r]*$/.test(token)) return;
	const value = Number(token);
	return value >= -2147483648 && value <= 2147483647 ? value : undefined;
}

// CommunityCenter accepts these aliases when indexing rooms. Keep the original
// dictionary key in the save and use the canonical name only for lookups.
const aliases = new Map([
	["CraftsRoom", "Crafts Room"],
	["FishTank", "Fish Tank"],
	["BoilerRoom", "Boiler Room"],
	["BulletinBoard", "Bulletin Board"],
	["Bulletin", "Bulletin Board"],
]);
export function bundleRoom(name: string) {
	return aliases.get(name) ?? name;
}

export function parseReward(text: string | undefined) {
	// Utility reads only the first three literal space-delimited tokens.
	// Preserve empty positions and recognize imported blueprints even when
	// the stack is nonpositive or extra tokens follow the count.
	const [kind = "", itemId, stack] = text?.split(" ", 3) ?? [];
	const quantity = bundleInteger(stack);
	if (
		!Object.hasOwn(rewardKinds, kind) ||
		itemId == null ||
		itemId === "" ||
		quantity === undefined
	)
		return;
	return { type: rewardKinds[kind] ?? "", itemId, quantity };
}

// The game restores default and level recipes on load and tests item names,
// which several IDs can share. Saved knowledge alone cannot prove that a
// blueprint will produce an item when the reward menu dereferences it.
export function isBlueprint(reward: ReturnType<typeof parseReward>) {
	return reward?.type === "BL" || reward?.type === "BBL";
}

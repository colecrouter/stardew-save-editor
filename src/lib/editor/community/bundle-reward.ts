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

export function parseReward(text: string | undefined) {
	// Utility splits on one literal space and reads the first three positions.
	// Collapsing whitespace could turn an empty stack token into a valid reward.
	const rewardTokens = text?.trimEnd().split(" ") ?? [];
	const stack = rewardTokens[2] ?? "";
	const rewardQuantity = /^\d+$/.test(stack) ? Number(stack) : undefined;
	return rewardTokens.length === 3 &&
		Boolean(rewardTokens[1]) &&
		rewardQuantity !== undefined &&
		rewardQuantity > 0 &&
		rewardQuantity <= 2147483647 &&
		Object.hasOwn(rewardKinds, rewardTokens[0] ?? "")
		? {
				type: rewardKinds[rewardTokens[0] ?? ""] ?? "",
				itemId: rewardTokens[1] ?? "",
				quantity: rewardQuantity,
			}
		: undefined;
}

// The game restores default and level recipes on load and tests item names,
// which several IDs can share. Saved knowledge alone cannot prove that a
// blueprint will produce an item when the reward menu dereferences it.
export function isBlueprint(reward: ReturnType<typeof parseReward>) {
	return reward?.type === "BL" || reward?.type === "BBL";
}

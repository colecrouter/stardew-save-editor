import data from "$generated/farmer-appearance.json";

export const farmerAppearance = data;

// Picker positions are dense even when the game's saved hairstyle IDs skip
// ranges. Keep the imported ID available when it has no catalog entry.
const hairPositions = new Map(
	data.hairIds.map((id, position) => [id, position]),
);
export function hairPickerPosition(id: number): number {
	return hairPositions.get(id) ?? id;
}

const hairFrames = new Map(
	Object.entries(data.hairFrames).map(([id, frame]) => [Number(id), frame]),
);
export function farmerHairFrame(id: number, covered: boolean) {
	const position = hairPositions.get(id);
	const coveredId =
		covered && position !== undefined ? data.coveredHair[position] : undefined;
	return hairFrames.get(coveredId ?? id);
}

// The game's arrows enumerate a contiguous range. The exporter checks that
// invariant, while keeping every atlas slot available for imported portraits.
export const maxFarmerAccessory =
	data.accessories.filter((frame) => frame.selectable).length - 1;

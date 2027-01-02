import { Data } from "effect";

import { CommandResource } from "$lib/shared/command-resource.ts";
import type appearance from "$resources/farmer-appearance";

function indexAppearance(data: typeof appearance) {
	// Picker positions are dense even where the game's saved hair IDs skip
	// ranges. The original ID is still useful for imported custom styles.
	const hairPositions = new Map(
		data.hairIds.map((id, position) => [id, position]),
	);
	return {
		...data,
		// Drawing can use every atlas slot. Edits use the contiguous range the
		// game exposes through its arrows, which the exporter validates.
		maxAccessory:
			data.accessories.filter((frame) => frame.selectable).length - 1,
		hairPickerPosition(id: number) {
			return hairPositions.get(id) ?? id;
		},
		hairFrame(id: number, covered: boolean) {
			const position = hairPositions.get(id);
			const coveredId =
				covered && position !== undefined
					? data.coveredHair[position]
					: undefined;
			return data.hairFrames[coveredId ?? id];
		},
	};
}

export type FarmerAppearance = ReturnType<typeof indexAppearance>;

class FarmerAppearanceLoadError extends Data.TaggedError(
	"FarmerAppearanceLoadError",
)<{
	cause: unknown;
}> {}

// Style controls, portraits and numeric edits share the import and index.
export const farmerAppearanceResource = new CommandResource<
	FarmerAppearance,
	FarmerAppearanceLoadError
>(
	() =>
		import("$resources/farmer-appearance").then(({ default: data }) =>
			indexAppearance(data),
		),
	(cause) => new FarmerAppearanceLoadError({ cause }),
);

import type { T_Microsoft_Xna_Framework_Color as SavedColor } from "../../../generated/save-format/save.ts";

/** Game color arithmetic shared by editor projections and controls. */
export function packRgba(R: number, G: number, B: number, A: number): number {
	// The save packs red into the low byte and alpha into the high byte, unsigned.
	return (
		(((A & 255) << 24) | ((B & 255) << 16) | ((G & 255) << 8) | (R & 255)) >>> 0
	);
}

/** Read the RGB bytes of a six- or eight-digit hex value. Callers validate their input format. */
export function readHexRgb(hex: string): [number, number, number] {
	return [
		Number.parseInt(hex.slice(1, 3), 16),
		Number.parseInt(hex.slice(3, 5), 16),
		Number.parseInt(hex.slice(5, 7), 16),
	];
}

/** Decode color strings exported with catalog rows, including their default alpha. */
export function readCatalogColor(
	value: string,
): [number, number, number, number] {
	// Exported hex colors can carry an alpha byte; RGB strings omit it.
	if (value.startsWith("#")) {
		const alpha = value.slice(7, 9).trim();
		return [
			...readHexRgb(value),
			alpha === "" ? 255 : Number.parseInt(alpha, 16),
		];
	}
	const channels = value
		.replace(/^rgb\(|\)$/g, "")
		.split(/[ ,]+/)
		.map(Number);
	const [R = 0, G = 0, B = 0, A = 255] = channels;
	return [R, G, B, A];
}

/** Read complete finite channels without supplying defaults or changing imported data. */
export function readRgba(value: unknown): readonly number[] | undefined {
	if (!record(value)) return undefined;
	// Keep the validated channel values rather than casting a later lookup;
	// malformed or incomplete extension colors remain unavailable to previews.
	const channels = ["R", "G", "B", "A"].map((key) => value[key]);
	return channels.every(finite) ? channels : undefined;
}

/** Render byte channels as CSS hex; callers choose their own input-validation policy. */
export function rgbaHex(
	channels: readonly number[],
	length: 3 | 6 | 8 = 6,
): string {
	const hex = channels.map((channel) => channel.toString(16).padStart(2, "0"));
	return `#${
		length === 3
			? hex
					.slice(0, 3)
					.map((channel) => channel[0])
					.join("")
			: hex.slice(0, length === 8 ? 4 : 3).join("")
	}`;
}
const record = (value: unknown): value is Record<string, unknown> =>
	value !== null && typeof value === "object" && !Array.isArray(value);
const finite = (value: unknown): value is number =>
	typeof value === "number" && Number.isFinite(value);
/** Valid RGB editing preserves alpha and opaque color members without filling absent data. */
export function colorHex(value: unknown): string | undefined {
	if (!record(value)) return undefined;
	const channels = readRgba(value);
	if (
		!channels ||
		!channels.every(
			(channel) => Number.isInteger(channel) && channel >= 0 && channel <= 255,
		)
	)
		return undefined;
	// A malformed packed representation cannot be silently repaired by changing RGB.
	if (
		Object.hasOwn(value, "PackedValue") &&
		(!finite(value["PackedValue"]) ||
			!Number.isInteger(value["PackedValue"]) ||
			value["PackedValue"] < 0 ||
			value["PackedValue"] > 4294967295)
	)
		return undefined;
	return rgbaHex(channels);
}
/** Rebuild only RGB and an existing packed mirror; alpha and every other member survive. */
export function itemColorPatch(
	value: unknown,
	hex: string,
): SavedColor | undefined {
	if (
		!record(value) ||
		colorHex(value) === undefined ||
		!/^#[0-9a-f]{6}$/i.test(hex)
	)
		return undefined;
	const [R, G, B] = readHexRgb(hex);
	return {
		...value,
		R,
		G,
		B,
		...(Object.hasOwn(value, "PackedValue")
			? {
					PackedValue: packRgba(R, G, B, Number(value["A"])),
				}
			: {}),
	};
}

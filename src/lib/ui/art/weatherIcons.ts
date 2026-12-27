import { hasOwnKey } from "../../shared/unknown.ts";

// The forecast uses the first frame of each game animation. Coordinates are
// in native pixels on the exported cursor sheets.
const icons = {
	Sun: { x: 413, y: 333 },
	Rain: { x: 465, y: 333 },
	GreenRain: { x: 178, y: 363, sheet: "Cursors_1_6.png" },
	Storm: { x: 413, y: 346 },
	Snow: { x: 465, y: 346 },
	Festival: { x: 413, y: 372 },
	Wedding: { x: 317, y: 421, width: 12, height: 8, top: 2 },
} satisfies Record<string, WeatherCrop>;

interface WeatherCrop {
	x: number;
	y: number;
	sheet?: "Cursors_1_6.png";
	width?: number;
	height?: number;
	top?: number;
}

/** Unknown/modded weather has no inferred picture; its text remains authoritative. */
export function weatherIconCrop(
	weather: string,
	season: string,
): WeatherCrop | undefined {
	if (weather === "Wind")
		return season === "winter"
			? icons.Snow
			: { x: season === "fall" ? 413 : 465, y: 359 };
	return hasOwnKey(icons, weather) ? icons[weather] : undefined;
}

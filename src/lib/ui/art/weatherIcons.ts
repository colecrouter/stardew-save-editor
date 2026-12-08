import { hasOwnKey } from "../../shared/unknown.ts";
import festival from "./weather/festival.png";
import greenRain from "./weather/green-rain.png";
import rain from "./weather/rain.png";
import snow from "./weather/snow.png";
import storm from "./weather/storm.png";
import sun from "./weather/sun.png";
import wedding from "./weather/wedding.png";
import fallWind from "./weather/wind-fall.png";
import springWind from "./weather/wind-spring.png";

const icons = {
	Sun: sun,
	Rain: rain,
	GreenRain: greenRain,
	Storm: storm,
	Snow: snow,
	Festival: festival,
	Wedding: wedding,
} as const;

/** Unknown/modded weather has no inferred picture; its text remains authoritative. */
export function weatherIconUrl(
	weather: string,
	season: string,
): string | undefined {
	if (weather === "Wind")
		return season === "winter"
			? snow
			: season === "fall"
				? fallWind
				: springWind;
	return hasOwnKey(icons, weather) ? icons[weather] : undefined;
}

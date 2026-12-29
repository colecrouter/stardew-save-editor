import type { CalendarEvent, CalendarNote } from "../calendar-events.ts";
import {
	festivalOn,
	type GameDate,
	isWeatherId,
	type WeatherId,
} from "../calendar.ts";

const labels = $derived({
	title: "Date and weather",
	seasons: {
		spring: "Spring",
		summer: "Summer",
		fall: "Fall",
		winter: "Winter",
	},
	// Game seasons always start on Monday, independent of the browser's week start.
	days: [
		"Monday",
		"Tuesday",
		"Wednesday",
		"Thursday",
		"Friday",
		"Saturday",
		"Sunday",
	],
	short: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
	weather: {
		Sun: "Sunny",
		Rain: "Rain",
		GreenRain: "Green rain",
		Wind: "Windy",
		Storm: "Storm",
		Festival: "Festival (sunny)",
		Snow: "Snow",
		Wedding: "Wedding (sunny)",
	} satisfies Record<WeatherId, string>,
});
export function calendarTitle() {
	return labels.title;
}
export function weekdays() {
	return labels.short;
}
export function seasonName(season: GameDate["season"]) {
	return labels.seasons[season];
}
export function weatherName(id: string) {
	return isWeatherId(id) ? labels.weather[id] : id;
}
export function formatDate(date: GameDate) {
	return `${labels.days[(date.day - 1) % 7]}, ${seasonName(date.season)} ${date.day}, Year ${date.year}`;
}
export function selectedDate(date: GameDate) {
	return /* @wc-include */ `${seasonName(date.season)} ${date.day}`;
}

// Only built-in festival identifiers enter this lookup. Resident names and
// unknown imported weather values remain exactly as supplied by the save.
function festivalName(name: string) {
	switch (name) {
		case /* @wc-ignore */ "Egg Festival":
			return "Egg Festival";
		case /* @wc-ignore */ "Flower Dance":
			return "Flower Dance";
		case /* @wc-ignore */ "Luau":
			return "Luau";
		case /* @wc-ignore */ "Trout Derby":
			return "Trout Derby";
		case /* @wc-ignore */ "Dance of the Moonlight Jellies":
			return "Dance of the Moonlight Jellies";
		case /* @wc-ignore */ "Stardew Valley Fair":
			return "Stardew Valley Fair";
		case /* @wc-ignore */ "Spirit's Eve":
			return "Spirit's Eve";
		case /* @wc-ignore */ "Festival of Ice":
			return "Festival of Ice";
		case /* @wc-ignore */ "SquidFest":
			return "SquidFest";
		case /* @wc-ignore */ "Night Market":
			return "Night Market";
		case /* @wc-ignore */ "Feast of the Winter Star":
			return "Feast of the Winter Star";
		case /* @wc-ignore */ "Desert Festival":
			return "Desert Festival";
		default:
			return name;
	}
}
export function calendarNote(note: CalendarNote) {
	switch (note) {
		case "seed":
			return "Bookseller dates are unavailable because the saved random seed or randomization mode is unsupported.";
		case "mail":
			return "Desert Festival availability is unknown because saved mail is unsupported.";
		case "none":
			return "No supported saved resident birthdays are available.";
		case "scope":
			return "Birthdays follow the saved residents. Future arrivals, custom villagers and weddings are not predicted.";
		default:
			return `${note.resident}'s birthday is unavailable because saved resident records disagree.`;
	}
}
export function eventLabel(
	event: CalendarEvent,
	accessible: boolean | undefined,
) {
	if (event.kind === "birthday" && event.resident !== undefined)
		return `${event.resident}'s birthday`;
	if (event.kind === "bookseller") return "Bookseller visiting";
	if (event.locked === true)
		return accessible === undefined
			? /* @wc-include */ "??? — Desert access unavailable"
			: /* @wc-include */ "??? — Desert access required";
	return festivalName(event.label);
}

// The model resolves the winning rule, including tomorrow's season rollover.
export function weatherReason(weather: WeatherId, date: GameDate) {
	const festival = festivalOn(date);
	if (festival)
		return weather === /* @wc-ignore */ "Sun"
			? `It's always sunny for the ${festivalName(festival.name)}`
			: `The ${festivalName(festival.name)} always has festival weather`;
	if (weather === /* @wc-ignore */ "Storm")
		return "There's always a storm on Summer 13 and 26";
	if (weather === /* @wc-ignore */ "GreenRain")
		return `Green rain falls on Summer ${date.day} in Year ${date.year}`;
	if (weather === /* @wc-ignore */ "Rain")
		return "The third day of a new farm rains";
	return date.day === 1
		? "The first day of every season is sunny"
		: "The first days of a new farm are sunny, apart from the third";
}

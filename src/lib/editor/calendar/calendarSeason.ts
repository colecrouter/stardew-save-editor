// Calendar rules use the lowercase season names saved by the game.
export const CalendarSeason = {
	Spring: "spring",
	Summer: "summer",
	Fall: "fall",
	Winter: "winter",
} as const;

export type Season = (typeof CalendarSeason)[keyof typeof CalendarSeason];

import { seasonName } from "../../calendar/i18n/calendar.svelte.ts";
import type { SaveDiagnostic } from "../save-diagnostics.ts";

// Only supply a localized role when the save has no player-provided name.
const labels = $derived({
	host: "The main player",
	missing: /* @wc-include */ "missing",
	unnamed: /* @wc-include */ "unnamed",
});
function farmerName({ name, index }: { name: string; index: number }) {
	return name.length > 0
		? name
		: index === 0
			? labels.host
			: `Farmhand ${index}`;
}

// Format the retained report at display time, including after a language change.
export function diagnosticMessage(issue: SaveDiagnostic): string {
	switch (issue.code) {
		case "missing-save":
			return "Not a Stardew Valley save (no <SaveGame> data)";
		case "unsupported-version":
			return `Unsupported game version "${issue.version.length > 0 ? issue.version : labels.missing}"`;
		case "invalid-id":
			return "Missing or invalid unique ID (uniqueIDForThisGame)";
		case "invalid-season":
			return `The season (${issue.value ?? labels.missing}) isn't spring, summer, fall or winter`;
		case "invalid-day":
			return `The day of the month (${issue.value}) isn't a number the game can read`;
		case "day-range":
			return `The day of the month (${issue.day}) isn't 1 to ${issue.max}`;
		case "invalid-year":
			return `The year (${issue.value}) isn't a number the game can read`;
		case "year-range":
			return `The year (${issue.year}) is less than 1`;
		case "unexpected-snow":
			return `It's snowing in ${seasonName(issue.season)}, and only snows in winter`;
		case "missing-player":
			return "Missing the main player";
		case "unnamed-player":
			return "The main player has no name";
		case "unnamed-farm":
			return "The farm has no name";
		case "missing-spouse":
			return "The wedding countdown points to a missing spouse friendship";
		case "nil-farmer":
			return "The farmhand list contains a nil farmer";
		case "money-range":
			return `${farmerName(issue.farmer)}'s money (${issue.value}) is out of range`;
		case "negative-money":
			return `${farmerName(issue.farmer)}'s money (${issue.amount}) is negative`;
		case "stat-range":
			return `${farmerName(issue.farmer)}'s ${issue.stat ?? labels.unnamed} stat (${issue.value}) is out of range`;
		case "nil-location":
			return "The location list contains a nil location";
		case "no-locations":
			return "The save has no locations";
		case "missing-location":
			return `Missing the ${issue.location} location`;
		case "invalid-bundle":
			return `The game cannot read bundle definition "${issue.key}"`;
		case "duplicate-bundle":
			return `Multiple bundle definitions use ID ${issue.id}`;
		case "pending-recipe":
			return `Bundle "${issue.key}" has a pending recipe reward that can crash the game if already learned. Mark it collected in the Community Center.`;
		case "empty-reward":
			return "The Community Center's missed-rewards chest tries to claim an empty Missing Bundle reward";
		case "invalid-reward":
			return `Bundle "${issue.key}" has an unreadable pending reward that may crash the game.`;
		case "room-count":
			return `The Community Center has ${issue.count} rooms recorded; the game expects 6 or 7`;
		case "missing-bundle":
			return `Reward ${issue.id} has no saved bundle definition and may crash the game if missing from game defaults.`;
		case "invalid-quality":
			return issue.count === 1
				? /* @wc-include */ `1 item has a quality the game can't read`
				: `${issue.count} items have a quality the game can't read`;
		case "unusual-quality":
			return issue.count === 1
				? /* @wc-include */ `1 item has an unusual quality (not normal, silver, gold or iridium)`
				: `${issue.count} items have an unusual quality (not normal, silver, gold or iridium)`;
		case "empty-stack":
			return issue.count === 1
				? /* @wc-include */ `1 item has a stack of less than 1`
				: `${issue.count} items have a stack of less than 1`;
	}
}

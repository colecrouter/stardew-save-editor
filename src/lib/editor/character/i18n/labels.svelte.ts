import { professionDefinitions, type SkillKey } from "../character-data.ts";

// Keep the editor's summaries aligned with each profession by name even if
// game indices or the order of the skill branches changes.
const professions = $derived({
	Rancher: {
		name: /* @wc-context: Skill profession */ "Rancher",
		description: "Animal products sell for more.",
	},
	Tiller: {
		name: /* @wc-context: Skill profession */ "Tiller",
		description: "Crops sell for more.",
	},
	Coopmaster: {
		name: /* @wc-context: Skill profession */ "Coopmaster",
		description: "Befriend coop animals faster; incubate eggs faster.",
	},
	Shepherd: {
		name: /* @wc-context: Skill profession */ "Shepherd",
		description: "Befriend barn animals faster; sheep grow wool faster.",
	},
	Artisan: {
		name: /* @wc-context: Skill profession */ "Artisan",
		description: "Artisan goods sell for more.",
	},
	Agriculturist: {
		name: /* @wc-context: Skill profession */ "Agriculturist",
		description: "Crops grow faster.",
	},
	Fisher: {
		name: /* @wc-context: Skill profession */ "Fisher",
		description: "Fish sell for more.",
	},
	Trapper: {
		name: /* @wc-context: Skill profession */ "Trapper",
		description: "Crab pots cost fewer resources to craft.",
	},
	Angler: {
		name: /* @wc-context: Skill profession */ "Angler",
		description: "Fish sell for more.",
	},
	Pirate: {
		name: /* @wc-context: Skill profession */ "Pirate",
		description: "Find more treasure while fishing.",
	},
	Mariner: {
		name: /* @wc-context: Skill profession */ "Mariner",
		description: "Crab pots no longer catch trash.",
	},
	Luremaster: {
		name: /* @wc-context: Skill profession */ "Luremaster",
		description: "Crab pots no longer need bait.",
	},
	Forester: {
		name: /* @wc-context: Skill profession */ "Forester",
		description: "Trees yield more wood.",
	},
	Gatherer: {
		name: /* @wc-context: Skill profession */ "Gatherer",
		description: "Chance to collect double forage.",
	},
	Lumberjack: {
		name: /* @wc-context: Skill profession */ "Lumberjack",
		description: "All trees can drop hardwood.",
	},
	Tapper: {
		name: /* @wc-context: Skill profession */ "Tapper",
		description: "Syrups sell for more.",
	},
	Botanist: {
		name: /* @wc-context: Skill profession */ "Botanist",
		description: "Foraged items have the highest quality.",
	},
	Tracker: {
		name: /* @wc-context: Skill profession */ "Tracker",
		description: "Reveals nearby forage locations.",
	},
	Miner: {
		name: /* @wc-context: Skill profession */ "Miner",
		description: "Ore veins yield extra ore.",
	},
	Geologist: {
		name: /* @wc-context: Skill profession */ "Geologist",
		description: "Chance for gems to appear in pairs.",
	},
	Blacksmith: {
		name: /* @wc-context: Skill profession */ "Blacksmith",
		description: "Metal bars sell for more.",
	},
	Prospector: {
		name: /* @wc-context: Skill profession */ "Prospector",
		description: "Find more coal.",
	},
	Excavator: {
		name: /* @wc-context: Skill profession */ "Excavator",
		description: "Find more geodes.",
	},
	Gemologist: {
		name: /* @wc-context: Skill profession */ "Gemologist",
		description: "Gems sell for more.",
	},
	Fighter: {
		name: /* @wc-context: Skill profession */ "Fighter",
		description: "Deal more damage and gain health.",
	},
	Scout: {
		name: /* @wc-context: Skill profession */ "Scout",
		description: "Critical strikes happen more often.",
	},
	Brute: {
		name: /* @wc-context: Skill profession */ "Brute",
		description: "Deal more damage.",
	},
	Defender: {
		name: /* @wc-context: Skill profession */ "Defender",
		description: "Gain more health.",
	},
	Acrobat: {
		name: /* @wc-context: Skill profession */ "Acrobat",
		description: "Special moves recharge faster.",
	},
	Desperado: {
		name: /* @wc-context: Skill profession */ "Desperado",
		description: "Critical strikes deal more damage.",
	},
} satisfies Record<
	(typeof professionDefinitions)[number]["name"],
	{ name: string; description: string }
>);
export function professionLabel(id: number) {
	const entry = professionDefinitions[id];
	return entry ? professions[entry.name].name : `Unknown profession ${id}`;
}
export function professionSummary(name: keyof typeof professions) {
	return professions[name].description;
}

const skills = $derived({
	farming: /* @wc-context: Skill */ "Farming",
	fishing: /* @wc-context: Skill */ "Fishing",
	foraging: /* @wc-context: Skill */ "Foraging",
	mining: /* @wc-context: Skill */ "Mining",
	combat: /* @wc-context: Skill */ "Combat",
} satisfies Record<SkillKey, string>);
export function skillLabel(key: SkillKey) {
	return skills[key];
}

// Both the form and its historical values describe these same fields.
const fields: Record<string, string> = $derived({
	money: /* @wc-context: Character field */ "Current funds",
	earnings: /* @wc-context: Character field */ "Lifetime earnings",
	health: /* @wc-context: Character field */ "Maximum health",
	stamina: /* @wc-context: Character field */ "Maximum stamina",
	"qi-gems": /* @wc-context: Character field */ "Qi Gems",
	"qi-coins": /* @wc-context: Character field */ "Qi Coins",
	hay: /* @wc-context: Character field */ "Hay (shared farm)",
	walnuts: /* @wc-context: Character field */ "Golden Walnuts (shared)",
	mine: /* @wc-context: Character field */ "Deepest mine (host)",
	"house-days": /* @wc-context: Character field */ "House upgrade days",
	"tool-days": /* @wc-context: Character field */ "Tool upgrade days",
	trash: /* @wc-context: Character field */ "Trash can level",
	HasDwarvishTranslationGuide:
		/* @wc-context: Character field */ "Dwarvish Translation Guide",
	HasRustyKey: /* @wc-context: Character field */ "Rusty Key",
	HasClubCard: /* @wc-context: Character field */ "Club Card",
	HasSpecialCharm: /* @wc-context: Character field */ "Special Charm",
	HasSkullKey: /* @wc-context: Character field */ "Skull Key",
	HasMagnifyingGlass: /* @wc-context: Character field */ "Magnifying Glass",
	HasDarkTalisman: /* @wc-context: Character field */ "Dark Talisman",
	HasMagicInk: /* @wc-context: Character field */ "Magic Ink",
	HasTownKey: /* @wc-context: Character field */ "Town Key",
	gold: /* @wc-context: Character field */ "Gold",
	slots: /* @wc-context: Character field */ "Backpack slots",
	houseLevel: /* @wc-context: Character field */ "House level",
	professions: /* @wc-context: Character field */ "Professions",
	masteryExperience: /* @wc-context: Character field */ "Mastery experience",
	masterySpent: /* @wc-context: Character field */ "Mastery levels spent",
	backpack: /* @wc-context: Character field */ "Backpack capacity",
	"house-cancel": /* @wc-context: Character field */ "Cancel house upgrade",
	"mastery-xp": /* @wc-context: Character field */ "Mastery XP",
});
export function fieldLabel(key: string) {
	if (Object.hasOwn(fields, key)) return fields[key] ?? key;
	// Only generated skill keys reach this branch. Keep unfamiliar keys visible.
	for (const [id, caption] of Object.entries(skills)) {
		if (key === `level:${id}`) return `${caption} level`;
		if (key === `experience:${id}`) return `${caption} experience`;
		if (key === `xp:${id}`) return /* @wc-include */ `${caption} XP`;
	}
	return key;
}
export function slotCount(size: number) {
	return `${size} slots`;
}

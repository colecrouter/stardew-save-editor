// Route groups never appeared in public URLs. Keep the flat bookmarks from
// the old editor mapped to the panel that now owns each workflow.
export const legacyBookmarks = {
	legacy: "/editor/calendar",
	backups: "/editor/calendar",
	appearance: "/editor/character",
	buildings: "/editor/buildings",
	bundles: "/editor/community",
	character: "/editor/character",
	chests: "/editor/storage",
	cooking: "/editor/recipes",
	crafting: "/editor/recipes",
	events: "/editor/events",
	farm: "/editor/farm",
	farmhands: "/editor/farmers",
	inventory: "/editor/inventory",
	"qi-quests": "/editor/qi",
	quests: "/editor/quests",
	relationships: "/editor/relationships",
} as const;

export type LegacyBookmark = keyof typeof legacyBookmarks;

// Only former public routes are aliases. Other unknown URLs still return 404.
export function isLegacyBookmark(value: string): value is LegacyBookmark {
	return Object.hasOwn(legacyBookmarks, value);
}

export const originalBackupsAnchor = "#original-save-backups";

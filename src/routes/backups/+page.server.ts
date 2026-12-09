import { originalBackupsAnchor } from "$lib/editor/files/backup-link.ts";
import { forwardBookmark } from "$lib/server/editor-bookmark.ts";

// Open the archive disclosure from the old standalone archive bookmark.
export const load = forwardBookmark("/editor/calendar", originalBackupsAnchor);

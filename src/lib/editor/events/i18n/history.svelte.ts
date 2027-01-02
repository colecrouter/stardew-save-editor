import type { Resources } from "../../resources.svelte.ts";
import type {
	EntityReviewChange,
	FieldReviewChange,
} from "../../review/review-contract.ts";
import {
	presentReviewChange,
	type ReviewRow,
} from "../../review/review-presentation.ts";
import type { EventReview } from "../event-review.ts";
import { eventText } from "../event-text.ts";
import { VanillaEventsById } from "../Events.ts";

const labels = $derived({
	title: "Events",
	// Each side describes one event. The Events filter describes several.
	seen: /* @wc-context: Status of one event */ "Seen",
	unseen: /* @wc-context: Status of one event */ "Not seen",
});

export function eventTitle() {
	return labels.title;
}

// Use the same catalog as the editor, retaining the ID to distinguish
// similarly named scenes and to identify events missing from the wiki. The
// copy is missing when its download failed. Name the event by ID then, rather
// than passing off the English title as the selected language.
type Copy = Awaited<Resources["eventCopy"]> | undefined;
function eventLabel(id: string, copy: Copy) {
	const event = VanillaEventsById.get(id);
	return event && copy
		? /* @wc-include */ `${eventText(event, copy).name} (#${id})`
		: `Event ${id}`;
}

export function eventHistory(detail: EventReview, copy: Copy) {
	const title = eventLabel(detail.id, copy);
	return detail.seen ? `Mark ${title} as seen` : `Mark ${title} as not seen`;
}

export function eventRow(
	change: EntityReviewChange | FieldReviewChange,
	copy: Copy,
): ReviewRow {
	// The seen list models membership, not whether a cutscene was played.
	// Leave any unrelated field changes to the generic renderer.
	if (
		change._tag === /* @wc-ignore */ "FieldChanged" ||
		change.eventId === undefined
	)
		return presentReviewChange(change);
	const added = change._tag === /* @wc-ignore */ "EntityAdded";
	return {
		label: eventLabel(change.eventId, copy),
		context: change.subject,
		before: added ? labels.unseen : labels.seen,
		after: added ? labels.seen : labels.unseen,
	};
}

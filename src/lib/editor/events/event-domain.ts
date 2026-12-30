import {
	bindImmediateField,
	type DomainEditPort,
} from "../fields/field-binding.ts";
import type { ImmediateField } from "../fields/immediate-field.ts";
import type { ImmutableView } from "../session/immutable-view.ts";
import { type EventFarmerView, setEventSeen } from "./event-operations.ts";
import { toEventId } from "./eventId.ts";
import { eventFeedback, eventIssue } from "./i18n/errors.svelte.ts";

/** Capture the selected farmer once; queued event changes never follow selection. */
export function createEventDomain(
	view: ImmutableView<EventFarmerView>,
	model: DomainEditPort,
) {
	return {
		...view,
		field(id: string, label: string): ImmediateField<boolean> {
			const saved = view.seen.find((row) => row.id === id);
			const issue = view.issue ?? saved?.issue;
			const key = `events:${JSON.stringify([view.farmerId, id])}`;
			return bindImmediateField(
				model,
				{
					key,
					label,
					value: saved !== undefined,
					available: view.supported && (!saved || saved.supported),
					reason: issue !== undefined ? eventIssue(issue) : undefined,
					formatError: eventFeedback,
				},
				(seen: boolean) => setEventSeen({ farmerId: view.farmerId, id, seen }),
			);
		},
		add: (id: string) =>
			model.commands.transact(
				setEventSeen({ farmerId: view.farmerId, id, seen: true }),
			),
		remove: (id: string) =>
			model.commands.transact(
				setEventSeen({ farmerId: view.farmerId, id, seen: false }),
			),
	};
}
export { toEventId };

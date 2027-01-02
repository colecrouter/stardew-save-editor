import {
	bindImmediateField,
	type DomainEditPort,
} from "../fields/field-binding.ts";
import type { ImmutableView } from "../session/immutable-view.ts";
import type { QiText } from "./game-text.svelte.ts";
import {
	qiDescription,
	qiError,
	qiName,
	qiOffer,
	qiReason,
} from "./i18n/qi.svelte.ts";
import { type QiOrdersView, setQiOrder } from "./qi-order-operations.ts";

/** Shared board identities are file-bound rather than tied to the selected farmer. */
export function createQiOrderDomain(
	view: ImmutableView<QiOrdersView>,
	model: DomainEditPort,
	text: QiText,
) {
	return {
		...view,
		rows: view.rows.map((row) => {
			// Search both catalog languages without changing the key of an open field.
			const name = row.known ? qiName(row.key, row.name, text) : row.name;
			const description = qiDescription(
				row.key,
				row.description,
				row.known,
				text,
			);
			const key = `qi-orders:${JSON.stringify([row.key, "offered"])}`;
			const offered = bindImmediateField(
				model,
				{
					key,
					label: qiOffer(name),
					formatError: qiError,
					value: row.offered || row.state !== undefined,
					available: row.offerAvailable,
					reason: qiReason(row.issue),
				},
				(value: boolean) => setQiOrder({ kind: "offer", key: row.key, value }),
			);
			return {
				...row,
				name,
				description,
				searchTerms: [
					row.key,
					row.name,
					row.description ?? "",
					name,
					description,
				],
				offeredField: offered,
				accept: () =>
					model.commands.transact(setQiOrder({ kind: "accept", key: row.key })),
				cancel: () =>
					model.commands.transact(setQiOrder({ kind: "cancel", key: row.key })),
			};
		}),
	};
}

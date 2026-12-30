import type { ObjectDiscard } from "../object-placement.ts";
import { discardImpact } from "../removal.ts";

const warnings = $derived({
	last: "This removes the last placed access point for shared storage. Its contents stay in the save.",
});

// Count the affected contents, independently of the number of removed containers.
function describe(kind: ObjectDiscard, count: number) {
	switch (kind) {
		case /* @wc-ignore */ "chest slots":
			return count === 1
				? /* @wc-include */ `${count} chest slot`
				: /* @wc-include */ `${count} chest slots`;
		case /* @wc-ignore */ "attachments":
			return count === 1
				? /* @wc-include */ `${count} attachment`
				: /* @wc-include */ `${count} attachments`;
		case /* @wc-ignore */ "Enrichers":
			return count === 1
				? /* @wc-include */ `${count} Enricher`
				: /* @wc-include */ `${count} Enrichers`;
		case /* @wc-ignore */ "Pressure Nozzles":
			return count === 1
				? /* @wc-include */ `${count} Pressure Nozzle`
				: /* @wc-include */ `${count} Pressure Nozzles`;
		case /* @wc-ignore */ "units of fertilizer":
			return count === 1
				? /* @wc-include */ `${count} unit of fertilizer`
				: /* @wc-include */ `${count} units of fertilizer`;
		case /* @wc-ignore */ "pieces of fruit":
			return count === 1
				? /* @wc-include */ `${count} piece of fruit`
				: /* @wc-include */ `${count} pieces of fruit`;
		case /* @wc-ignore */ "sign displays":
			return count === 1
				? /* @wc-include */ `${count} sign display`
				: /* @wc-include */ `${count} sign displays`;
		case /* @wc-ignore */ "sign messages":
			return count === 1
				? /* @wc-include */ `${count} sign message`
				: /* @wc-include */ `${count} sign messages`;
		case /* @wc-ignore */ "machine batches":
			return count === 1
				? /* @wc-include */ `${count} machine batch`
				: /* @wc-include */ `${count} machine batches`;
		case /* @wc-ignore */ "furniture displays":
			return count === 1
				? /* @wc-include */ `${count} furniture display`
				: /* @wc-include */ `${count} furniture displays`;
		case /* @wc-ignore */ "stored furniture items":
			return count === 1
				? /* @wc-include */ `${count} stored furniture item`
				: /* @wc-include */ `${count} stored furniture items`;
	}
}
export function discardWarning(...args: Parameters<typeof discardImpact>) {
	const { owned, lastAccess } = discardImpact(...args);
	const details = [];
	if (owned.size > 0) {
		const summary = Array.from(owned, ([kind, count]) =>
			describe(kind, count),
		).join(", ");
		details.push(`This will discard ${summary}.`);
	}
	if (lastAccess) details.push(warnings.last);
	return details.join(" ");
}

import type generatedTastes from "$resources/gifttastes";

export type GiftTastes = typeof generatedTastes;

class GiftTastesResource {
	#request: Promise<GiftTastes> | undefined;
	// Wait for friendship guidance or gift search to ask for the table. Both
	// consumers share the same request, including any load failure.
	#promise = $derived.by(
		() =>
			(this.#request ??= import("$resources/gifttastes").then(
				({ default: tastes }) => tastes,
			)),
	);

	get promise() {
		return this.#promise;
	}
}

export const giftTastesResource = new GiftTastesResource();

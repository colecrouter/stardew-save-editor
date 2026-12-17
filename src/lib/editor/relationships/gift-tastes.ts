import { ResourceRequest } from "$lib/shared/resource-request.ts";
import type generatedTastes from "$resources/gifttastes";

export type GiftTastes = typeof generatedTastes;

class GiftTastesResource {
	// Wait for friendship guidance or gift search to ask for the table. Both
	// consumers share the same in-flight request and successful result.
	#request = new ResourceRequest<GiftTastes>(() =>
		import("$resources/gifttastes").then(({ default: tastes }) => tastes),
	);

	get promise() {
		return this.#request.promise;
	}
}

export const giftTastesResource = new GiftTastesResource();

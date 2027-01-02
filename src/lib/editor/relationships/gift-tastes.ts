import { ResourceRequest } from "$lib/shared/resource-request.ts";
import type generatedTastes from "$resources/gifttastes";

export type GiftTastes = typeof generatedTastes;

// Wait for friendship guidance or gift search to ask for the table. Both
// consumers share the same in-flight request and successful result.
export const giftTastesResource = new ResourceRequest<GiftTastes>(() =>
	import("$resources/gifttastes").then(({ default: tastes }) => tastes),
);

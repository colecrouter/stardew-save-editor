import { ResourceRequest } from "$lib/shared/resource-request.ts";

// Views and writes use the same editable IDs and English labels for this build.
export const collectionResource = new ResourceRequest(
	async () => (await import("$resources/progress-collections")).default,
);
export const collectionsCatalog = {
	get shipping() {
		return collectionResource.required.shipping;
	},
	get fish() {
		return collectionResource.required.fish;
	},
};

import { ResourceRequest } from "$lib/shared/resource-request.ts";

// Birth and rename share the game character keys, which remain case-sensitive.
export const characterNames = new ResourceRequest<ReadonlySet<string>>(
	async () => {
		const { default: names } = await import("$resources/character-names");
		return new Set(names);
	},
);

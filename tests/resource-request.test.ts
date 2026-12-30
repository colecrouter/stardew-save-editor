import { expect, it, vi } from "vitest";

import { ResourceRequest } from "../src/lib/shared/resource-request.ts";

it("shares an in-flight resource request and retries a failed load", async () => {
	const first = Promise.withResolvers<number>();
	const second = Promise.withResolvers<number>();
	const load = vi
		.fn<() => Promise<number>>(() => second.promise)
		.mockReturnValueOnce(first.promise);
	const resource = new ResourceRequest(load);

	const failed = resource.promise;
	expect(resource.promise).toBe(failed);
	first.reject(new Error("Unavailable"));
	await expect(failed).rejects.toThrow("Unavailable");

	const retry = resource.promise;
	expect(retry).not.toBe(failed);
	expect(resource.ready).toBeUndefined();
	expect(() => resource.required).toThrow(
		"Resource accessed before preparation",
	);
	second.resolve(42);
	await expect(retry).resolves.toBe(42);
	expect(resource.promise).toBe(retry);
	expect(resource.ready).toBe(42);
	expect(resource.required).toBe(42);
});

it.each(["resolve", "reject"] as const)(
	"keeps a newer request when a replaced request settles via %s",
	async (outcome) => {
		const first = Promise.withResolvers<number>();
		const load = vi
			.fn<() => Promise<number>>(() => Promise.resolve(2))
			.mockReturnValueOnce(first.promise);
		const resource = new ResourceRequest(load);

		const replaced = resource.promise;
		resource.reset();
		const active = resource.promise;
		await expect(active).resolves.toBe(2);
		const failure = new Error("Superseded failure");
		const result = replaced.then(
			(value) => ({ value }),
			(error: unknown) => ({ error }),
		);
		if (outcome === "resolve") first.resolve(1);
		else first.reject(failure);

		expect(await result).toEqual(
			outcome === "resolve" ? { value: 1 } : { error: failure },
		);
		expect(resource.promise).toBe(active);
		expect(resource.ready).toBe(2);
	},
);

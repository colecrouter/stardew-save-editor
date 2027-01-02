import { Effect } from "effect";

import { ResourceRequest } from "./resource-request.ts";

// Commands join the same in-flight work as views. Read the promise when
// the Effect runs so a failed attempt never poisons a later command.
export class CommandResource<T, E> extends ResourceRequest<T> {
	readonly load: Effect.Effect<T, E>;

	constructor(fetch: () => Promise<T>, failure: (cause: unknown) => E) {
		super(fetch);
		this.load = Effect.tryPromise({
			try: () => this.promise,
			catch: failure,
		});
	}
}

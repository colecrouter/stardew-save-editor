// Share work across tracked templates and untracked Effect commands. A failed
// request is still delivered to its current callers, but a later read can retry.
export class ResourceRequest<T> {
	#request: Promise<T> | undefined;
	#value: T | undefined;

	constructor(private readonly load: () => Promise<T>) {}

	get promise(): Promise<T> {
		if (this.#request) return this.#request;
		const request = this.load().then(
			(value) => {
				// An earlier request may finish after the UI has explicitly retried.
				if (this.#request === request) this.#value = value;
				return value;
			},
			(error: unknown) => {
				if (this.#request === request) this.reset();
				throw error;
			},
		);
		this.#request = request;
		return request;
	}

	get ready() {
		return this.#value;
	}

	reset() {
		this.#request = undefined;
		this.#value = undefined;
	}
}

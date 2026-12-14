import type requirements from "$resources/achievement-requirements";
import type catalog from "$resources/progress";

export type ProgressDiagnosticData = {
	readonly catalog: typeof catalog;
	readonly requirements: typeof requirements;
};

class ProgressDiagnosticsResource {
	// Both diagnostic tabs use these exports. Open them together on demand and
	// share the result across revisions and saves.
	#request: Promise<ProgressDiagnosticData> | undefined;
	#promise = $derived.by(
		() =>
			(this.#request ??= Promise.all([
				import("$resources/progress"),
				import("$resources/achievement-requirements"),
			]).then(([{ default: catalog }, { default: requirements }]) => ({
				catalog,
				requirements,
			}))),
	);

	get promise() {
		return this.#promise;
	}
}

export const progressDiagnosticsResource = new ProgressDiagnosticsResource();

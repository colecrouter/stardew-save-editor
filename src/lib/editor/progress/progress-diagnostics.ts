import { ResourceRequest } from "$lib/shared/resource-request.ts";
import type requirements from "$resources/achievement-requirements";
import type catalog from "$resources/progress";

export type ProgressDiagnosticData = {
	readonly catalog: typeof catalog;
	readonly requirements: typeof requirements;
};

// Both diagnostic tabs use these exports. Open them together on demand and
// share the result across revisions and saves.
export const progressDiagnosticsResource =
	new ResourceRequest<ProgressDiagnosticData>(() =>
		Promise.all([
			import("$resources/progress"),
			import("$resources/achievement-requirements"),
		]).then(([{ default: catalog }, { default: requirements }]) => ({
			catalog,
			requirements,
		})),
	);

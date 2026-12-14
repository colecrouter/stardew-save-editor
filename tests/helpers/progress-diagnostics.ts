import { extraAchievementDiagnostics as diagnose } from "../../src/lib/editor/progress/achievement-diagnostics.ts";
import { readProgress as project } from "../../src/lib/editor/progress/progress-data.ts";
import { progressDiagnosticsResource } from "../../src/lib/editor/progress/progress-diagnostics.svelte.ts";

const diagnostics = await progressDiagnosticsResource.promise;
export const { catalog, requirements: cropRequirements } = diagnostics;

// Domain tests exercise pure calculations with the same diagnostic fixture as the UI.
export const readProgress = (document: Parameters<typeof project>[0]) =>
	project(document, diagnostics);
export const extraAchievementDiagnostics = (
	document: Parameters<typeof diagnose>[0],
	farmer: Parameters<typeof diagnose>[1],
) => diagnose(document, farmer, cropRequirements);

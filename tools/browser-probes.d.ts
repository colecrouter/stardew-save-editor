// These globals belong only to browser automation's isolated pages/workers.
// Production tsconfigs do not include them: an application cannot rely on probes.
export interface ExportSample {
	elapsedMs: number;
	pickerMs: number;
	active: boolean;
	bytes: number;
	maxStallMs: number;
	cloneCallsMs: number[];
}
declare global {
	interface Window {
		exportBenchmark: {
			samples: ExportSample[];
			cloneCalls: number[];
			started: number | undefined;
			lastTick: number;
			maxStallMs: number;
			timer?: number;
		};
		pickerProbe: {
			events: Array<{
				stage: string;
				active?: boolean;
				elapsedMs?: number;
				name?: string;
				message?: string;
			}>;
			started: number;
		};
		__ownedDownloadUrls: Set<string>;
	}
}

import * as Sentry from "@sentry/sveltekit";
import {
	browserSessionIntegration,
	captureConsoleIntegration,
	handleErrorWithSentry,
	replayIntegration,
} from "@sentry/sveltekit";

import { dev } from "$app/env";

// Production reports errors; local development stays within its own console.
if (!dev) {
	Sentry.init({
		dsn: "https://3567a44e61e1ade55642d2d49277e73a@o4508581503172608.ingest.us.sentry.io/4508581737136128",

		tracesSampleRate: 1.0,

		// This sets the sample rate to be 10%. You may want this to be 100% while
		// in development and sample at a lower rate in production
		replaysSessionSampleRate: 0,

		// If the entire session is not sampled, use the below sample rate to sample
		// sessions when an error occurs.
		replaysOnErrorSampleRate: 1.0,

		// If you don't want to use Session Replay, just remove the line below:
		integrations: [
			replayIntegration({
				// Keep editor labels and game content readable. Save identity text is
				// marked where it renders, and input and attribute masking use SDK defaults.
				maskAllText: false,
				blockAllMedia: false,
			}),
			// Error calls can report handled exceptions with their original stacks.
			// Warnings remain available as breadcrumbs and in Replay.
			captureConsoleIntegration({ levels: ["error"] }),
			browserSessionIntegration({
				lifecycle: "page",
			}),
		],

		ignoreErrors: [
			// This appears to be a common cache miss error(?)
			"dynamically imported module",
			"Unable to preload CSS for",
			"Importing a module script failed.",
		],

		// Sentry 11 captures explicit logger calls without an enableLogs opt-in.
	});
}

// If you have a custom error handler, pass it to `handleErrorWithSentry`
export const handleError = dev ? undefined : handleErrorWithSentry();

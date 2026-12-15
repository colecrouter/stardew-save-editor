import { spawnSync } from "node:child_process";

// Kit resolves its Vite config with MODE during sync. Generate the asset path
// types from the fixture tree so type checking works before exporting any art.
const result = spawnSync(
	process.execPath,
	["node_modules/@sveltejs/kit/svelte-kit.js", "sync"],
	{ env: { ...process.env, MODE: "fixtures" }, stdio: "inherit" },
);
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;

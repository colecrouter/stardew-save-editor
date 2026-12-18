import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// The exporter publishes only to an absent path. Give each build a fresh
// destination inside its own temporary directory so existing exports can stay
// available to dev servers and other builds.
const workspace = mkdtempSync(join(tmpdir(), "stardew-build-"));
const env = {
	...process.env,
	STARDEW_RESOURCE_PATH: join(workspace, "resources"),
};

try {
	const dump = spawnSync(
		"dotnet",
		["run", "--project", "tools/xnbhack/AssetDump.csproj"],
		{
			env,
			stdio: "inherit",
		},
	);
	if (dump.error) throw dump.error;
	// Build only after the export is complete. Windows resolves Vite+'s command
	// shim through the shell, and the export path goes through the environment.
	const result =
		dump.status === 0
			? spawnSync("vp build", { env, shell: true, stdio: "inherit" })
			: dump;
	if (result.error) throw result.error;
	process.exitCode = result.status ?? 1;
} finally {
	rmSync(workspace, { recursive: true, force: true });
}

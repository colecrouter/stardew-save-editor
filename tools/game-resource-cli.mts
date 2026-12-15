import { Effect, Stream } from "effect";
import { CliError } from "effect/cli";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

export const filename = "game-resources.tar.gz.age";
export const pinPath = "game-resources.lock.json";
export const fail = (message: string) =>
	Effect.fail(new CliError.UserError({ cause: message }));

export const run = Effect.fnUntraced(function* (
	program: string,
	args: string[],
	{ capture = false, cwd }: { capture?: boolean; cwd?: string } = {},
) {
	const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
	const child = yield* spawner.spawn(
		ChildProcess.make(program, args, {
			cwd,
			stdin: capture ? "ignore" : "inherit",
			stdout: capture ? "pipe" : "inherit",
			stderr: "inherit",
		}),
	);
	// Drain stdout before waiting for exit, and check the status even
	// when a failed API query has already produced some output.
	const output = capture
		? yield* Stream.mkString(Stream.decodeText(child.stdout))
		: "";
	const exitCode = yield* child.exitCode;
	if (exitCode !== 0)
		return yield* fail(`${program} exited with code ${exitCode}.`);
	return output.trim();
}, Effect.scoped);

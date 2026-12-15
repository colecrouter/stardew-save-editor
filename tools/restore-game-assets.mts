import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { Config, Effect, FileSystem, Option, Path, Schema } from "effect";
import { CliError, Command, Flag } from "effect/cli";

import project from "../package.json" with { type: "json" };
import { fail, filename, pinPath, run } from "./game-resource-cli.mts";

const releasePin = Schema.fromJsonString(
	Schema.Struct({
		gameVersion: Schema.String,
		repository: Schema.String,
		releaseTag: Schema.String,
		filename: Schema.Literal(filename),
		sha256: Schema.String,
	}),
);

const command = Command.make(
	"assets:restore",
	{
		output: Flag.String("output").pipe(Flag.optional),
		archive: Flag.String("archive").pipe(Flag.optional),
		pin: Flag.String("pin").pipe(Flag.withDefault(pinPath)),
	},
	({ output, archive, pin }) =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const paths = yield* Path.Path;
			const config = yield* Config.option(
				Config.String("STARDEW_RESOURCE_PATH"),
			);
			const configured =
				Option.getOrUndefined(output) ?? Option.getOrUndefined(config);
			// Match the local exporter and dev server for blank path settings.
			const destination = paths.resolve(
				configured === undefined || configured.trim() === ""
					? ".cache/xnbhack/resources"
					: configured,
			);
			const pinned = yield* Schema.decodeEffect(releasePin)(
				yield* fs.readFileString(pin),
			);
			if (
				!/^[\w.-]+\/[\w.-]+$/.test(pinned.repository) ||
				pinned.releaseTag.trim() === "" ||
				!/^[a-f0-9]{64}$/.test(pinned.sha256)
			) {
				return yield* fail(
					"The pin must identify a GitHub release and a lowercase SHA-256.",
				);
			}
			if (yield* fs.exists(destination)) {
				return yield* fail(
					`Restore destination already exists: ${destination}`,
				);
			}

			// A local copy can be reused for testing or an offline restore. Both
			// inputs go through the same verification and decryption subprocess.
			let local: string;
			if (Option.isSome(archive)) {
				local = paths.resolve(archive.value);
			} else {
				const directory = yield* fs.makeTempDirectoryScoped({
					prefix: "stardew-resources-",
				});
				yield* run("gh", [
					"release",
					"download",
					"--repo",
					pinned.repository,
					"--pattern",
					pinned.filename,
					"--dir",
					directory,
					"--",
					pinned.releaseTag,
				]);
				local = paths.join(directory, pinned.filename);
			}
			yield* run("dotnet", [
				"run",
				"--project",
				"tools/xnbhack/restore/ResourceRestore.csproj",
				"--",
				local,
				pinned.sha256,
				destination,
			]);
		}).pipe(
			Effect.scoped,
			Effect.mapError((cause) =>
				cause instanceof CliError.UserError
					? cause
					: new CliError.UserError({ cause }),
			),
		),
).pipe(
	Command.withDescription("Restore the pinned encrypted resource bundle."),
);

Command.run(command, { version: project.version }).pipe(
	Effect.provide(NodeServices.layer),
	NodeRuntime.runMain,
);

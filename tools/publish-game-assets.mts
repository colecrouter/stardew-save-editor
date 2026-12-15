import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import {
	Config,
	Console,
	Crypto,
	Effect,
	FileSystem,
	Option,
	Path,
	Stream,
} from "effect";
import { CliError, Command, Flag } from "effect/cli";
import { Hex } from "effect/encoding";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

import project from "../package.json" with { type: "json" };

const filename = "game-resources.tar.gz.age";
const pinPath = "game-resources.lock.json";
const fail = (message: string) =>
	Effect.fail(new CliError.UserError({ cause: message }));

const run = Effect.fnUntraced(function* (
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

const github = (args: string[]) => run("gh", args, { capture: true });

// Validate flags and render help before the handler contacts GitHub.
const required = (name: string, description: string) =>
	Flag.String(name).pipe(
		Flag.map((value) => value.trim()),
		Flag.filter(
			(value) => value !== "",
			() => "Value cannot be empty.",
		),
		Flag.withDescription(description),
	);
const optional = (name: string, description: string) =>
	Flag.String(name).pipe(Flag.withDescription(description), Flag.optional);

const flags = {
	releaseTag: required("tag", "Existing GitHub Release tag."),
	gameVersion: required("game-version", "Stardew Valley version exported."),
	recipient: optional(
		"recipient",
		"Public age key. Defaults to AGE_RECIPIENT.",
	),
	archive: optional("archive", "Reuse an existing encrypted archive."),
	repo: optional("repo", "Repository in owner/repo form. Defaults to gh's."),
};

const publish = Effect.fnUntraced(function* (
	options: Command.Command.Config.Infer<typeof flags>,
) {
	const fs = yield* FileSystem.FileSystem;
	const paths = yield* Path.Path;
	const crypto = yield* Crypto.Crypto;
	const { releaseTag, gameVersion, repo } = options;
	const { archive: retry, recipient: publicKey } = options;

	// Resolve the release before an expensive export. The pin records the
	// repository so a later consumer fetches from the same origin.
	const repository =
		Option.getOrUndefined(repo) ??
		(yield* github([
			"repo",
			"view",
			"--json",
			"nameWithOwner",
			"--jq",
			".nameWithOwner",
		]));
	if (!/^[\w.-]+\/[\w.-]+$/.test(repository)) {
		return yield* fail("Expected a GitHub repository in owner/repo form.");
	}
	const endpoint = `repos/${repository}/releases/tags/${encodeURIComponent(releaseTag)}`;
	const remoteDigest = github([
		"api",
		endpoint,
		"--jq",
		`.assets[] | select(.name == "${filename}") | (.digest // "pending")`,
	]);
	const existingDigest = yield* remoteDigest;

	let archive: string;
	if (Option.isSome(retry)) {
		if (Option.isSome(publicKey)) {
			return yield* fail(
				"Use either --archive to resume or --recipient to export.",
			);
		}
		archive = paths.resolve(retry.value);
		if (paths.basename(archive) !== filename) {
			return yield* fail(`The archive file must be named ${filename}.`);
		}
	} else {
		if (existingDigest !== "") {
			return yield* fail(
				`Release ${releaseTag} already contains ${filename}. Use a new release tag or resume with --archive.`,
			);
		}
		const recipient =
			Option.getOrUndefined(publicKey) ??
			Option.getOrUndefined(
				yield* Config.option(Config.String("AGE_RECIPIENT")),
			);
		if (recipient === undefined || recipient.trim() === "") {
			return yield* fail(
				"Pass --recipient or set AGE_RECIPIENT to the public age key.",
			);
		}

		// Keep encrypted output outside the Effect scope so a failed upload
		// can retry with the same ciphertext.
		const parent = paths.resolve(".cache/xnbhack/publish");
		yield* fs.makeDirectory(parent, { recursive: true });
		const directory = yield* fs.makeTempDirectory({
			directory: parent,
			prefix: "bundle-",
		});
		archive = paths.join(directory, filename);
		yield* run("dotnet", [
			"run",
			"--project",
			"tools/xnbhack/AssetDump.csproj",
			"--archive",
			archive,
			"--recipient",
			recipient,
		]);
	}

	yield* Effect.gen(function* () {
		// A retry can accept a local path. Check the age format before
		// publishing the file and hash the bytes GitHub will receive.
		const bytes = yield* fs.readFile(archive);
		const versionLine = "age-encryption.org/v1\n";
		if (
			new TextDecoder().decode(bytes.subarray(0, versionLine.length)) !==
			versionLine
		) {
			return yield* fail(`Expected a binary age archive: ${archive}`);
		}
		const sha256 = Hex.encode(yield* crypto.digest("SHA-256", bytes));

		// A lost response may leave the exact file on GitHub. Compare
		// digests before allowing the pin to refer to the release.
		if (existingDigest === "") {
			yield* run(
				"gh",
				["release", "upload", "--repo", repository, "--", releaseTag, filename],
				{
					cwd: paths.dirname(archive),
				},
			);
		}
		const uploadedDigest =
			existingDigest === "" ? yield* remoteDigest : existingDigest;
		if (uploadedDigest !== `sha256:${sha256}`) {
			return yield* fail(
				`GitHub did not report the expected SHA-256 for ${filename} on ${releaseTag}.`,
			);
		}

		// Stage the pin beside its destination so a rename publishes it
		// once the remote hash matches. Scope cleanup removes the staging area.
		const pin = { gameVersion, repository, releaseTag, filename, sha256 };
		const temporaryPin = yield* fs.makeTempFileScoped({
			directory: paths.dirname(paths.resolve(pinPath)),
		});
		yield* fs.writeFileString(
			temporaryPin,
			`${JSON.stringify(pin, null, "\t")}\n`,
		);
		yield* fs.rename(temporaryPin, pinPath);
		yield* Console.log(`Pinned ${releaseTag} in ${pinPath}.`);
	}).pipe(
		Effect.scoped,
		Effect.tapError(() =>
			Console.error(`Archive path for --archive retry: ${archive}`),
		),
	);
});

const command = Command.make("assets:publish", flags, (options) =>
	publish(options).pipe(
		Effect.mapError((cause) =>
			cause instanceof CliError.UserError
				? cause
				: new CliError.UserError({ cause }),
		),
	),
).pipe(
	Command.withDescription(
		"Publish an encrypted Stardew Valley resource bundle.",
	),
);

Command.run(command, { version: project.version }).pipe(
	Effect.provide(NodeServices.layer),
	NodeRuntime.runMain,
);

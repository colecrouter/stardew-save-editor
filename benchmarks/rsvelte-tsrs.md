# rsvelte and tsrs adoption probe

tsrs and rsvelte are considerably faster on the existing app and test projects.
Keep the current validation tasks while evaluating coverage. The tested releases
leave gaps in lint policy, Svelte warnings, and Effect diagnostics. SvelteKit
also still uses the TypeScript 6 JavaScript API to generate route types.

## Benchmark

The probe used revision `7a027d53`, Node 24.18.0 on Linux x64, and an Intel
Core i7-2600K. It ran `node tools/sync-fixtures.mts` before timing. The tools
ran sequentially in three rounds on the same checkout, with normal filesystem
caches and default concurrency. Each row compares median elapsed seconds.
These are local timings for individual commands. The lint workloads and the
Effect diagnostic coverage differ, so the timings do not estimate a replacement
for the full `vpr check`.

| Scope                    | Current (s) |            Candidate (s) |
| ------------------------ | ----------: | -----------------------: |
| Svelte lint              |      16.686 | 0.165 (warnings, exit 1) |
| TypeScript · app         |       3.258 |                    0.679 |
| TypeScript · tests       |       4.712 |                    1.013 |
| TypeScript · Node        |       0.349 |                    0.119 |
| TypeScript · tooling     |       2.817 |                    0.643 |
| Svelte typecheck · app   |       9.564 |                    2.463 |
| Svelte typecheck · tests |      10.747 |                    3.613 |

The baseline was ESLint 10.15.0, the project's Effect-patched TypeScript 7.0.2
executable, and svelte-check 4.7.8 with `--tsgo --fail-on-warnings`. The
candidates were `@rsvelte/cli@0.7.6` and `tsrs@7.1.0-rc.5`. The candidate
lint command was `rsvelte lint --deny-warnings src tests`. Both standalone
compilers ran `--noEmit -p <tsconfig>`. Each rsvelte component check ran
`rsvelte typecheck` from the repository root with a temporary
`rsvelte.config.json` containing
`{"plugins":{"typescript.check":{"tsconfig":"tsconfig.app.json"}}}` for the app,
then the same setting with `tsconfig.tests.json` for tests. The candidate tools
were installed in a temporary directory, with tsrs linked into the project for
rsvelte's compiler resolution. See the [rsvelte CLI guide](https://github.com/baseballyama/rsvelte/blob/main/apps/cli/README.md)
and [tsrs package documentation](https://www.npmjs.com/package/tsrs).

## Svelte rule configuration

The combined `@rsvelte/cli@0.7.6` reads Oxlint-style configuration. Enable
`svelte/valid-compile` explicitly as an error to move compiler warnings into
the lint gate. An intentional missing-alt image and an unused CSS selector
both triggered that rule and produced exit 1. The separate `@rsvelte/lint`
package uses a different configuration format and defaults to its own
`recommended` preset.
[Combined CLI configuration](https://github.com/baseballyama/rsvelte/blob/main/apps/cli/README.md)
[Standalone lint configuration](https://www.npmjs.com/package/@rsvelte/lint)

[The benchmark config](rsvelte-lint.json) disables the default correctness
category for this component-only pass, then enables the supported active Svelte
rules from the current ESLint config plus `svelte/valid-compile`. The four rule
IDs rejected by rsvelte were omitted. The experiment leaves general script lint
to the existing Oxlint pass. Run it from the project root with the candidate CLI
installed:

```bash
git ls-files -z -- 'src/*.svelte' 'tests/*.svelte' |
  xargs -0 rsvelte lint -c benchmarks/rsvelte-lint.json --deny-warnings
```

All 135 tracked components passed in each of three runs (0.105, 0.108, and
0.118 seconds). The configured probe is closer to the ESLint workload than
the default lint timing above. The existing ESLint task also runs a custom
resource-import rule in templates, and the experimental config cannot yet
replace that coverage. The tracked-file command is for measurement and
excludes untracked components.

## Compatibility findings

- **ESLint.** The current lint task passes. rsvelte's default lint emits unused
  variable warnings and exits 1 with `--deny-warnings`. A config generated from
  the project's effective Svelte rules failed to load because rsvelte did not
  recognize `comment-directive`, `no-unused-props`,
  `require-event-dispatcher-types`, or `system`. The configured
  `button-has-type` rule did flag a test button. A separate probe put
  `import("$generated/location-weather.json")` in a Svelte await block. The
  project's ESLint rule rejected it, while rsvelte with the same resource-import
  plugin configured gave no diagnostic. Preserve that template coverage before
  removing ESLint and its plugins.
- **svelte-check.** Both component project checks exited successfully. rsvelte
  also caught an intentional TypeScript assignment error in a standalone
  component when run with Svelte installed. An image without alt text caused
  the existing svelte-check warning gate to exit 1, while the rsvelte typecheck
  and default lint probes succeeded. The configured compiler rule above closes
  that gap for the tested accessibility and CSS diagnostics. The dev command uses
  svelte-check's watch mode. A migration needs equivalent warning and watch
  behavior.
- **TypeScript 7.** Standalone tsrs passed the measured configurations.
  `@effect/tsgo@0.68.1` supports a patched tsrs beta and explicitly rejects
  `7.1.0-rc.5`. The published `@effect/tsgo@0.78.0` lists support through
  `7.1.0-rc.3` and targets newer Oxlint builds than the 1.93.0 bundled here.
  A migration should pin a compatible Effect build and verify that it catches
  an intentional Effect diagnostic. The editor also points directly at
  `@typescript/native`, so its language server needs a deliberate migration.
  [Effect integration documentation](https://www.npmjs.com/package/@effect/tsgo/v/0.78.0)
- **TypeScript 6.** Installed SvelteKit 3.2.0 imports the JavaScript compiler
  API in `src/core/sync/ts.js`. Its route-type generator returns early when that
  import is unavailable, which means a successful sync can still skip
  generating route declarations on a clean checkout. The
  `effect-language-service patch` install step and workspace editor SDK also
  use the JavaScript TypeScript package. tsrs supplies a native compiler CLI
  and language server. Removing TypeScript 6 needs a compatible JavaScript API
  provider or upstream changes to those integrations.

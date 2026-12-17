# Tests

Start with the smallest command that exercises the change. See the local
[validation policy](../AGENTS.md#test-validation) for when to run the full suite.

```sh
npm test -- tests/editor/farm.test.ts
npm test -- tests/editor/farm
npm test -- tests/editor/farm.test.ts -t "invalid farm"
npm test -- --project node
vpr test:browser
vpr check
```

## Fixture selection

| Coverage                      | Arrangement and responsibility                                                                                                           |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Domain, history and model     | Start with a fresh synthetic document and populate the fields that drive the rule, command or history transition.                        |
| Component                     | Open a synthetic editor document and assert the rendered state and interaction.                                                          |
| Codec                         | Use focused XML to exercise the representation, validation or normalization under test.                                                  |
| Preservation                  | Add opaque fields or unrelated records to a synthetic document. Compare the whole result when unintended mutation would be a regression. |
| Full-save integration         | Use the public save when the guarantee depends on real-world compatibility or broad round-trip preservation.                             |
| Worker and production browser | Exercise transport, cancellation, lifecycle and deployment behavior at the real boundary.                                                |

For a money-rule test, use `documentFixture({ player: farmerFixture({ money: 100 }) })`.
For an editor interaction, pass `editorFixture()` to `openTestEditor`,
then unmount the component before closing the editor. For a preservation test,
include an unrelated record and compare it after the edit. Export and reimport
when preservation through XML is the guarantee. A public-save compatibility
test should use the real import and export boundaries with the bundled fixture.

### Preservation coverage

Use these existing owners when deciding whether a feature-level round trip
adds an independent guarantee.

| Guarantee                                                  | Existing owner                                                           |
| ---------------------------------------------------------- | ------------------------------------------------------------------------ |
| Public-save preservation through real worker transport     | [Worker save processing](engine/save-processing.test.ts)                 |
| Compressed import, byte/stream parity and malformed inputs | [Blob import](engine/blob-import.test.ts)                                |
| Export cleanup, cancellation and serialization failure     | [Save lifecycle](engine/save.test.ts)                                    |
| Multiple domains in one export and rollback on failure     | [Domain transactions](engine/domain-transactions.test.ts)                |
| Undo, review and import retry through the editor           | [Editor workflow](editor/workflow.svelte.test.ts)                        |
| Browser export failure and retry                           | [Export failure workflow](editor/export-failure-workflow.svelte.test.ts) |

### Timing reference

The [successful baseline CI run](https://github.com/colecrouter/stardew-save-editor/actions/runs/50182029235)
on `d2f6e525` spent 4 minutes 7 seconds in `npm test`. Before the fixture
migration, the bounded local suite passed 1,218 tests in 461.77 seconds wall time
on Node 24.18.0. It used 3.17 GiB peak sampled aggregate RSS, including
Chromium, and 861 child CPU seconds (186% of one logical CPU). Host swap counters
increased by 1,745 pages in and 751 pages out while other processes were active.
The nine invalid-farm cases reported 35.75 seconds in a separate focused run.

The post-migration run on `d6af99b5` also passed 1,218 tests, in 377.92
seconds wall time. It used 3.49 GiB peak sampled aggregate RSS and 765 child CPU
seconds (202% of one logical CPU). Host swap counters increased by 2,077 pages
in and 2,999 pages out. Both local runs used two Node workers and one Chromium
page. The proposed full-suite target remains unmet.

| First-to-last test span by project |  Before |   After |
| ---------------------------------- | ------: | ------: |
| Node                               | 265.7 s | 237.8 s |
| Chromium components                | 138.2 s |  87.1 s |
| Routed navigation                  |  24.8 s |  23.3 s |

The longest files in the post-migration run were the engine save contracts
(41.94 s), editor session (32.33 s), full-save app workflows (25.10 s), and
worker save processing (24.82 s). A subsequent targeted run separated the
session preservation case from ordinary session rules.

The table compares Vitest’s reported per-file test execution times. Startup,
import and browser setup also contribute to an end-to-end focused command.

| Suite                                                                         |  Before |  After |
| ----------------------------------------------------------------------------- | ------: | -----: |
| Farm domain, with two preservation scenarios moved to full-save integration   | 54.04 s | 0.17 s |
| Buildings domain                                                              | 25.29 s | 0.55 s |
| Buildings component                                                           |  3.49 s | 1.05 s |
| Farm component                                                                |  9.93 s | 0.72 s |
| Application file workflow                                                     |  5.73 s | 0.60 s |
| Backpack component                                                            | 14.85 s | 0.72 s |
| Editor session rules, with the unmodified save round trip kept in integration | 31.87 s | 0.37 s |

Record the revision, worker limits, Node version and machine load when comparing
runs. These observations are references and do not establish acceptance thresholds.

For a local run with per-file timings, use both Vitest reporters:

```sh
STARDEW_TEST_NODE_WORKERS=2 STARDEW_TEST_BROWSER_WORKERS=1 \
  npm test -- --reporter=default --reporter=json --outputFile.json=/tmp/stardew-tests.json
```

Run each configuration separately. Measure elapsed time and CPU over the full
command. Sample memory across the whole process tree, including Chromium, and
record swap-in and swap-out deltas. Compare the project output and JSON timings
to see whether a small number of suites account for the difference.

The concurrency comparison uses the same six files in each run:

```text
tests/editor/farm.test.ts
tests/editor/buildings.test.ts
tests/editor/inventory-operations.test.ts
tests/editor/backpack.svelte.test.ts
tests/editor/farm.svelte.test.ts
tests/editor/workflow.svelte.test.ts
```

| Node workers | Chromium pages |    Wall | Peak RSS |  CPU | Swap in/out pages | Node span | Chromium span |
| -----------: | -------------: | ------: | -------: | ---: | ----------------: | --------: | ------------: |
|            1 |              1 | 26.64 s | 2.31 GiB | 153% |            80 / 0 |    3.87 s |        3.08 s |
|            2 |              1 | 24.62 s | 2.01 GiB | 175% |            79 / 0 |    2.20 s |        3.17 s |
|            3 |              1 | 23.58 s | 2.08 GiB | 186% |           108 / 0 |    0.95 s |        3.16 s |
|            2 |              2 | 24.64 s | 2.39 GiB | 180% |            81 / 0 |    2.16 s |        2.06 s |

All four configurations passed 81 tests. These are sequential observations on
a loaded workstation with separate Vite caches and a warm filesystem cache.
CPU uses one logical CPU as 100%. The project spans measure first-to-last tests
and exclude project startup. Host swap counters include other processes. The
two-worker, one-page default keeps concurrency bounded. The focused timings
alone cannot establish how the expensive full-save suites scale beyond it.

## Commands

- `vpr test:asset-dump`: catalog extraction regressions and filesystem publication/rollback
  for the .NET generator; no game installation or graphics device required.
- `npm test`: application/domain/component and shared regression tests (Vite+ Vitest 5,
  Node by default, Chromium for `*.svelte.test.ts`).
- `vpr test:editor`: the narrower application editor suite.
- `vpr test:browser`: Vitest Browser Mode component tests in headless Chromium.
  Run `npx playwright install chromium` once locally; CI installs the browser and
  its system dependencies before the default suite, which includes these tests.
- `vpr test:game-data`: checks generated-module types and runs the XML codec
  tests in Node against committed fixtures.
- `vpr test:game-data:compiler`: runs the synthetic compiler cases with the
  .NET 10 SDK. Neither task requires a game installation.
- `vpr check`: static checks, including native TypeScript and Svelte checks
  for application test files and component harnesses.
- `npm test -- tests/engine`: engine contracts, codec preservation, and worker checks
  in the root Vitest Node project, using the shared Effect dependency installation.
- `vpr effect:diagnostics:tests`: Effect diagnostics for all application and
  engine tests.

The app and its shared tests use one npm installation with separate TypeScript
scopes. The root `tsconfig.json` lets editors discover the app, test and tooling
projects while leaving file ownership to those scopes. `tsconfig.app.json` checks browser
application code; `tsconfig.tests.json`
adds the test environment without introducing Node globals into the app scope.
`config/tsconfig.node.json` covers build and development tooling. Engine tests belong to
`tsconfig.tests.json` alongside the application tests.

The root runner uses `node` for domain and tooling tests, `browser` for
`*.svelte.test.ts` component tests, and `browser-routes` for the routed navigation
suite against a real Kit server. DOM-only policy tests use the Svelte suffix to
select the browser. Use `npm test -- --project node` or `vpr test:browser`
to run one runtime.

Browser tests use real Chromium globals, workers and IndexedDB. Testing
Library render/fireEvent tests run alongside vitest-browser-svelte locator tests.
Shared setup installs component cleanup, Kit page-state mocks and the assertion
budget. Use `vpr test:browser --headless=false` to inspect tests locally.

Vitest keeps generated Kit modules, Vite dependency caches and its public-save
snapshot in a process-owned directory under `.svelte-kit/vitest`. Normal exit
removes that directory, and the next run reaps owned directories whose processes
have exited. The app and type generation continue to use `.svelte-kit`. The
configuration isolation test checks that cleanup leaves another process's active
files intact.

`tests/helpers/timeouts.ts` owns the shared test (120 seconds), hook (30 seconds),
and assertion (30 seconds) deadlines. Vitest projects inherit these limits, and
Browser Mode also uses the assertion deadline for input actions. These are
stuck-test guards, not performance targets. Testing Library's global async timeout
uses the same assertion budget as Browser Mode. Use
`expect.poll` for asynchronous model observations and `expect.element` for browser DOM assertions; both inherit
`expect.poll.timeout`. Standalone browser tools still have separate runner settings. Browser locators use exact matching
by default; use a regular expression for partial names and `toMatchTextContent`
for partial text assertions. Await browser unmount before closing the file-owned model.

Synthetic builders live in `tests/helpers/fixtures`. They return fresh decoded
documents without importing the public save or codec. Public-save suites import
`tests/integration/helpers/full-save.ts` explicitly. Vite prepares a devalue
snapshot on demand, preserving bigint and undefined. Chromium reads it through
Vitest's Node-side file command. Each isolated consumer gets independent mutable
copies, and modified XML continues through the production codec.

The default run uses two Node workers, then one Chromium page at a time.
Routed navigation runs last with one page. To benchmark a different limit, run
`STARDEW_TEST_NODE_WORKERS=1 STARDEW_TEST_BROWSER_WORKERS=1 npm test`.
Both overrides accept positive integers. Keep unrelated heavyweight processes
idle when comparing timings.

`tests/editor/workspace.ts` owns common workspace setup and unmount-before-file-close cleanup. Keep feature assertions and
special cancellation/lifetime setup explicit. Use `documentFixture` for rule tests and
`editorFixture` when a model also needs a calendar projection. Retain full-save
cases for preservation. All Vitest suites inherit the shared runner deadlines,
including full import/export work with the event-based codec. Individual tests
and async assertions do not override them. These budgets detect stuck
correctness tests, not acceptable runtime latency.
UI interaction suites can open decoded fixtures through
`tests/helpers/open-editor.ts`. This uses the production model, history and export
service while avoiding a full XML import for each interaction. Application/engine
codec tests retain the real byte import boundary; malformed in-memory domain tests
do not first serialize values that the codec is expected to reject.
Never commit private user saves.

Domain tests import `it` from `@effect/vitest` and return an Effect from
`it.effect`, usually with `Effect.gen`. The adapter owns the test scope, interrupts
timed-out fibers and runs finalizers; do not duplicate `runPromise(scoped(...))`
helpers. Keep plain synchronous assertions on ordinary `it`, and use ordinary
async tests when exercising the application's Promise or browser boundary.
`it.effect.each` passes each case as one value (destructure tuple rows), and its
timeout/options argument follows the Effect callback. Test services include a
controlled clock; use `it.live` only when the behavior requires real Effect time.
Import `vi` directly from `vitest` so its hoisted mocks are recognized by Vitest.

`openEditorBlob(processingLayer, blob, ...)` is the browser file-import entry:
its worker opens the Blob stream locally. `openEditor(processingLayer, bytes, ...)`
retains the byte-based API for existing tools and fixtures. Both require an
explicit execution choice.
The app supplies `SaveProcessingBrowser`. Component and unit fixtures select `SaveProcessingSync`; tests that only need a failure or pending
operation can supply a mock layer. Engine application integration tests select
`SaveProcessingNode` from `tests/helpers/save-processing-node.ts`, exercising real
worker threads with the same RPC client and handlers as the browser. The Node
adapter lives beside these shared helpers and uses the same Effect installation
as the application and engine tests.

Engine comparison executors and store/Atom harnesses are test-only reference
fixtures, not alternate application runtimes. Engine tests run in the Vitest Node project; worker
transport tests use real Node worker threads. No coverage percentage is currently measured.

For production browser smoke, build and run preview separately, then:

```sh
node --import tsx tools/smoke-editor-browser.mjs
```

Use `--url` for a different full editor URL, `--chromium` for an installed executable
and `--output` for evidence (default `/tmp/v2-browser-smoke.json`). It checks four
viewport sizes, edit/history, desktop native drag and exact export/reimport. It
starts no server and installs no browser. Restart preview after rebuilding.
Validate native devices, VoiceOver and performance budgets separately from this smoke test.

To investigate native save-picker activation, run an existing dev server and then:

```sh
node tools/probe-save-picker-browser.mjs --output /tmp/save-picker-probe.json
```

This covers the native trusted-click picker behavior that the mocked component tests cannot observe.
It uses installed Chrome and the public `TestSave` fixture at
1×, 6× and 20× CPU throttling. It records activation at the trusted click and
picker call, picker acquisition latency, and Chrome's native rejection. Headless
`AbortError` means the picker request was canceled; `SecurityError` with inactive
activation reproduces the production failure. It adds no synthetic export delay.
Use `--url` for a production preview or deployed build and `--channel` for another
installed Chromium channel. Sentry requests are blocked to avoid recording probe
errors in production. The probe observes behavior rather than asserting a timing
budget, since execution time depends on the machine and browser. It asserts that
activation is still present at the picker; cancellation then skips export.

To measure export preparation in the current editor, build and
start production preview, then run:

```sh
node tools/benchmark-export-browser.mjs --output /tmp/export-benchmark.json
```

The benchmark imports the public fixture, accepts a fake
destination without writing to disk, and reports the median of five warmed exports after a separate
first sample. OS picker interaction and disk writes are excluded. It also records
main-thread clone timings, picker latency and heartbeat stalls. Use `--url` for another base URL, including its trailing
slash. The 1× result compares ordinary wall time; the 6× result diagnoses where
work runs. Chrome throttles the renderer while workers run at their ordinary speed.
Pass `--baseline-url` to run the same probe on a second build served separately.

To exercise V2's actual import/export Effect worker transport against production preview:

```sh
npx playwright install chromium
vpr test:browser:save-processing --output /tmp/save-worker.json
```

This uses Playwright Chromium and the public fixture; pass `--channel chrome` or
`--chromium /path/to/chromium` to use an installed browser instead. CI runs this command against a production build and
retains JSON and screenshot evidence. It checks worker constructor/module-load
failures and successful retry, compressed import,
import cancellation and error recovery, loading phases and disabled duplicate
actions, full parsed-save preservation, sender buffer detachment after transfer,
typed validation failures, termination while a response is pending, and retry
after an injected worker error. Input transfer leaves the caller's bytes intact.
The destination is simulated without writing to disk; Sentry traffic is blocked.
Use `--url` to override the default preview URL. With `--output`, loading screenshots
are saved alongside the JSON evidence. The ordinary browser smoke also
checks the anchor fallback, editing/history and reimport at four viewport sizes.

Component coverage in `tests/editor/import-loading.svelte.test.ts` also cancels
while the processing layer is still acquiring, verifies resource release, and
opens the same file again successfully.

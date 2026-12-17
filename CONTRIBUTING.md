# Contributing

This project is built in NodeJS, with [Svelte 5](https://svelte.dev/) and [SvelteKit 3](https://svelte.dev/docs/kit/introduction).

## Development

### Quick Start

Use [NodeJS 24](https://nodejs.org/en/download/) (24.11 or later). CI uses the same
major version. npm installs the local [Vite+](https://viteplus.dev/) toolchain; a
global Vite+ installation is optional. For a real game export, install the
.NET 8 SDK and set the game path as shown below.

```bash
# Clone repository
git clone https://github.com/colecrouter/stardew-save-editor.git
cd stardew-save-editor

# Install dependencies
npm ci

# Export from your local Stardew installation, then start dev
git submodule update --init --recursive tools/xnbhack/upstream
export STARDEW_GAME_PATH="/path/to/Stardew Valley"
npm exec -- vpr dump
npm exec -- vp dev
```

For platform-specific exporter setup, see [Updating Game Assets](#updating-game-assets).

Both commands use `.cache/xnbhack/resources` by default. Set
`STARDEW_RESOURCE_PATH` for both commands to use a different directory,
including one outside the checkout. On PowerShell, set
`$env:STARDEW_RESOURCE_PATH`. Use a new directory when exporting another version,
then restart the dev server with that path. Dev uses checkout copies of
separately maintained artwork such as farmer layers, weather sprites, and
achievement icons.

Use `vp dev --mode fixtures` to run with synthetic resources from a clean checkout.

### Validation without a game dump

Run `vpr check` and `npm test` with the checked-in save codec and test
fixtures. The Vite resource aliases select synthetic catalogs in Vitest and
when building with `vp build --mode fixtures`. CI uses that build for
its browser smoke test. Checks and fixture builds use a separate asset tree with
synthetic PNGs and JPEGs at the paths the editor expects. The bundled forecast
icons also use a stand-in in fixture mode. Keep new asset fixtures
small and match the dimensions when tests exercise sprite crops. The standard
app build uses real artwork, and the dump checks the UI atlas sizes against the
editor's crop geometry.

### Updating Game Assets

Install the .NET 8 SDK (or a newer SDK plus the .NET 8 runtime) and a
vanilla PC copy of Stardew Valley. Then run:

```bash
git submodule update --init --recursive tools/xnbhack/upstream
export STARDEW_GAME_PATH="/path/to/Stardew Valley"
vpr dump
```

On PowerShell, set `$env:STARDEW_GAME_PATH = "C:\path\to\Stardew Valley"`.
On macOS, point it at the directory containing `Stardew Valley.dll` inside the
app bundle. The command runs our [XnbHack integration](tools/xnbhack) directly,
including all transformations into `generated` and `static/assets`. SMAPI and
mods are not needed,
and nothing is installed into the game directory. The first run restores pinned
NuGet dependencies. On Windows, enable Developer Mode so the integration can
create its temporary Content link. XnbHack creates a temporary game instance,
so it needs a working graphics display; on headless Linux, run
`xvfb-run -a vpr dump` with Mesa available.

The dump stages unpacking and publishes the generated catalogs and selected
textures to the local dev directory. It discards the raw unpack. Use
`vpr dump:checkout` to refresh the inputs for a standard checkout build. That
command replaces `content`, `generated`, and `static/assets` together and rolls
back if publication fails. Pages restores the bundle selected by
`game-resources.lock.json`. Build outputs stay under
`tools/xnbhack/bin` and `obj`.
The upstream source is pinned as the `tools/xnbhack/upstream` Git submodule; its
MIT license is included there. Only running the asset dump requires initializing
this submodule. Normal app builds and the fixture-based asset tests do not.

`generated/location-weather.json` joins `Data/Locations`, `Data/LocationContexts`
and map-level `LocationContext` properties. XnbHack writes maps as TMX files under
`content/Maps`. The normal dump regenerates this lookup as well. App
checks and tests use a synthetic lookup and do not require unpacked maps.

Farm previews load a per-layout `generated/farm-map-art-<layout>.json` module
and shared PNG tilesheets. The exporter compiles artwork and placement masks
from the same TMX input, including composed greenhouse variants. Browser tests
use synthetic artwork modules.

`generated/pets.json` contains supported pet appearances and icon rectangles from
`Data/Pets`. The normal asset dump generates it and copies both cursor sheets.
See [asset extraction](tools/xnbhack/README.md) for provenance and generator tests.

If you need assets that aren't copied from that command, you can modify it in `tools/xnbhack/WorldCatalog.cs`.

`generated/buildings.json` contains the synchronous placement, housing, and
upgrade rules. The farm map and building thumbnails load source rectangles
from `generated/building-sprites.json`. The selected building's detail view
loads English descriptions and reference costs from
`generated/building-guidance.json`. These tables come from `Data/Buildings`
through `tools/xnbhack/WorldCatalog.cs`. Animal adoption and capability checks
load `generated/farmanimals.json` when needed.

Villager descriptions aren't in the game files: `src/lib/editor/relationships/villagers.json` is copied by hand from the [Stardew Valley Wiki](https://stardewvalleywiki.com) (CC BY-NC-SA 3.0), so edit it directly.

Event names aren't in the game files: they're kept by hand in `src/lib/editor/events/events.json`, copied from the Stardew Modding Wiki's [List of Vanilla Event IDs](https://stardewmodding.wiki.gg/wiki/List_of_Vanilla_Event_IDs) (CC BY-SA 4.0).

`generated/quests.json` is `Data/Quests`, parsed by `tools/xnbhack/QuestCatalog.cs` the way the game reads it
(`Quest.getQuestFromId`), so completing a story quest in the editor can start the next one.

When migrating a streamed resource, keep a small synthetic fixture for tests that
need its runtime data. Keep checks that compare complete exported tables in the
exporter. Gift guidance uses `tests/fixtures/gifttastes.json`, and the asset
dump validates every recommendation against its exported item metadata keys.

Resource declarations in `src/types` describe the JSON shape. In TypeScript,
derive resource types from those declarations and keep decoded or UI types with
their consumers.

Use the shared resource promise even when the UI can skip a loading indicator.
For optional details such as icons, await the resource in the smallest part of
the view that needs it and render that detail when it is ready. This keeps the
rest of the view usable and gives the same result as a synchronous read once the
data arrives. Show local loading feedback when users are waiting to use a control
or see essential content. Handle failures where the missing data affects what
the user can see or do.

### Progress diagnostics

`generated/progress-collections.json` supplies the vanilla shipping and fishing
membership and labels shared by collection views and count edits.
`generated/progress.json` supplies Perfection friendship thresholds, monster
goals, and achievement metadata. The Progress diagnostic tabs load it on demand.
The normal asset dump regenerates it through `tools/xnbhack/ProgressCatalog.cs`.
Its synthetic generator cases run with `vpr test:asset-dump`.

`src/lib/editor/progress/progress-data.ts` reads committed saves without granting awards,
delivering mail or triggering endgame events. Perfection takes each customized
farmer's best whole category result, counts constructed buildings worldwide and
uses walnuts found rather than the spendable balance. Stardrops and monster goals
contribute only when their full category is complete; waivers add percentage points.
Missing or ambiguous evidence produces score bounds instead of fabricated zeros.
Progress projections consume decoded `SaveDocument` values. The generated schema
and `SaveCodec` own scalar/container validation; commands validate proposed edits.
Projections check optional evidence and game-specific constraints, rather than
revalidating CLR types or integer ranges. Direct callers must supply schema-valid
documents; malformed-input tests belong at the codec boundary.
Stardrop mail checks use each farmer's own mailbox; only the host can inherit the
obsolete save-level mailbox during migration.
Mod-added requirements and runtime conditions are outside this vanilla calculation.

The Achievements view separates recorded game IDs from current requirement
diagnostics. Saved awards survive edits which lower the underlying progress;
platform unlock state cannot be inferred. Awards without a requirement evaluator
remain uncertain while showing their saved status. Museum donations and crop
membership come from `generated/achievement-requirements.json`; the asset dump
regenerates it with the other progress data. Power books follow the game's explicit
nineteen-stat list, excluding skill books and the Queen of Sauce cookbook.

Steam artwork and its provenance live in `static/assets/achievements`; the asset
workspace preserves that maintained folder during a dump. Icon state follows saved
award membership, independently of any platform account.

Event checks use saved visit/movie/mine markers and the raccoon family's seven-day
growth delay. Fair and Luau scores are transient game-event state, so their recorded
awards are the only durable outcome evidence. An Infinity weapon in the selected
farmer's inventory is positive ownership evidence; absence cannot disprove past
ownership. Each historical fallback explains that evidence in the view instead of
inventing counters or treating platform unlocks as known. Tests belong in
`tests/editor/progress*.test.ts` and `achievement-diagnostics.test.ts`.

Progress hides spoilers by default; only a stored explicit opt-out reveals them.
The preference is read synchronously before creating Progress markup. Missing,
unrecognised or inaccessible storage keeps spoilers hidden, and storage failures
still allow a session-only toggle. This preference affects only Progress and never
changes the save or history. Hidden awards use Data/Achievements' visibility flag
and reveal only when the selected farmer has a recorded award; unknown award membership stays concealed. Missing
or unrecognised catalog visibility flags are treated as hidden, and boolean
spellings are compared without case sensitivity. Searches intentionally match the
displayed placeholder for concealed awards: the policy hides identities and
requirements, not award existence or counts. Evidence
and requirement meters are omitted. Concealed artwork is sampled into a 6×6
canvas and enlarged as a pixel mosaic. Ordinary collection and recipe checklists,
counts and score bounds remain visible. Obelisks, Golden Clock and Golden Walnuts
use neutral milestone names until positive saved progress exists in that category;
Stardrop source names reveal individually when their requirement is complete.
Other editor sections can still expose spoilers.

### Collection editing

Progress's Shipping collection and Fishing tabs edit the selected farmer's vanilla collection
records. The committed `generated/progress-collections.json` catalog bounds both projections
and commands. Shipping covers the complete vanilla shipping collection, including
forage and animal products as well as the crop achievement lists. Unknown entries
and unrelated saved data remain intact. Missing dictionaries and ambiguous farmer
identifiers are read-only; duplicate target keys are rejected atomically.

Both commands accept whole counts from 0 through signed-Int32 maximum. A positive
count adds or updates the exact collection key; zero removes that key, including
an imported zero-valued record. Collection completion checks membership, so saving
a zero value would not clear credit. Removal also removes that entry's metadata;
Undo restores the full entry. Existing positive edits retain entry order and opaque
members. Fishing keys are qualified object IDs; shipping keys are unqualified.

`Farmer.caughtFish` saves `[count, largest size]`. Fishing count edits preserve the
existing size; a new record explicitly starts with size 0 rather than an inferred
historical size. Unknown array layouts or negative saved values remain read-only.
Removing a fish clears its size record too. These are collection evidence edits:
they do not sell inventory, add income, replay quests/dialogue/festivals, grant
awards, deliver mail, or synchronize the separate lifetime `fishCaught` stat.
The local vanilla `Stats.checkForFishingAchievements` recalculates that stat and
checks awards/reward mail when gameplay invokes it; the editor does not promise
immediate game-side rewards or platform unlocks. These semantics were checked
against `Farmer.caughtFish` and `Stats.checkForFishingAchievements` in the local
decompiled game source. Runtime game validation remains separate from save tests.

Commands publish through the existing history queue; controls use captured
farmer/item identities and immediate-field gesture grouping. Domain tests cover
preservation, rejection, multiplayer ownership, Undo/Redo and XML export/reimport;
Chromium component tests cover editing, read-only feedback and tab state.

Collection lists follow Recipes' catalog order, with icons, recorded/missing totals,
search by name or ID, All/Missing/Recorded filters, and 24-card incremental rendering.
The focused card stays mounted when an edit changes its filter membership until
blur, preserving multi-digit entry and Undo grouping. Summary counts describe saved
key membership, including imported zero-count entries; they are not a substitute
for the diagnostics' requirement checks. Read-only record counts remain explicit.
Other recorded shipments are shown separately, in saved order with duplicates,
without changing the vanilla collection denominator. Search covers those entries
too; known object IDs get catalog names/icons and unknown IDs retain a fallback.
These additional records are read-only and preserved through export/reimport.

This slice does not make arbitrary Progress diagnostics writable. Existing recipe,
skill, friendship and building editors retain their own domain contracts. Museum
donation placement, walnut source flags, Stardrop sources, monster kills, power-book
effects, waivers and historical award/event reconstruction need separate scoped
operations before any direct editing support is claimed.

### Child editing

The Children tab under Relationships includes existing children from saved FarmHouse/Cabin character
lists, including nested building interiors. Renaming changes the exact saved
`name` and matching `friendshipData` and `giftedItems` keys for every saved farmer
in one transaction. Missing dictionaries stay absent; values, entry order,
parent IDs, hats, age, appearance and unknown data stay intact.

This contract was checked against the local decompiled source at
`82cfb6feb29e6d17ba2d394af4315b98467dd92f`: `Child` constructor,
`translateName`, `checkAction`, `doneTossing` and `canTalk`; `Character.displayName`
is XML-ignored and derived from the internal name. `Child.reloadSprite` can
repair a missing parent at runtime; the editor deliberately does not infer that
repair. `BirthingEvent` and `PlayerCoupleBirthingEvent` disambiguate internal
names with spaces. Existing trailing spaces are preserved when resolving old
keys; new names must have no surrounding whitespace or control characters.

`generated/character-names.json` contains sorted `Data/Characters` keys and is
regenerated by the normal asset dump. The initial keys were extracted from the
local unpacked vanilla data. They reserve names even for characters absent from
the save. Existing character names and destination friendship/gift-history keys
also prevent collisions; records are never merged. Ambiguous names, parents,
dictionaries, custom child classes and unsupported home types remain read-only.
Mod-defined references beyond these vanilla fields cannot be inferred.

Child portraits use the vanilla Baby/Toddler sheets copied by the asset dump.
They select an idle frame from the saved stage, gender and skin tone; unknown
representations retain an initial. Toddler portraits compose the front hat frame
with Child.draw's offset and first-frame hair crop. The searchable hat combobox
uses Inventory's catalog matching and item renderer; No hat has no item sprite.
These idle portraits do not simulate runtime animation. Both relationship tabs retain their mounted
controls, so switching tabs preserves private structured child drafts.

Edit child opens one draft for name, gender, skin tone, days old/development stage
and hat action. Apply submits only changed fields in one history transaction;
Cancel abandons them all. Keep hat preserves the exact imported record, including
custom metadata. Replacement uses the trusted Inventory factory; removal is explicit
and does not move the previous hat to inventory.

`Child.dayUpdate` increments `daysOld` then selects stages at 13, 27 and 55 days.
An explicit age edit writes `daysOld`, `age` and serialized `Speed` together (4 for
toddlers, 1 otherwise). It does not simulate overnight events, reposition the child,
reset daily interaction state, or rearrange beds. `GetChildIndex` sorts siblings by
age, so changing days can affect which bed the game assigns. Moving to a younger
development stage requires a saved crib in the home; edits within or advancing
from an existing stage do not introduce that requirement. Unknown saved stages
retain the strict crib check for ages under 55 days.
`Child.checkAction` equips hats only at stage 3; a younger
age with a saved hat requires explicit removal, and new hats require toddler stage.
Appearance/name edits alone preserve unfamiliar ages and hats. The age cap leaves
room for the next signed-Int32 day increment.

The form captures a revision on first input. Apply uses the command queue's
revision check plus the captured saved address, old name and parent ID, so edits
made while child details are being drafted require Cancel and a fresh draft. Each
successful Apply is one Undo entry; review shows edited fields and linked
relationship membership changes, with other serialized differences retained.

Automated coverage belongs in `tests/editor/children.test.ts`,
`children-edit.test.ts` and `children.svelte.test.ts`. For manual in-game validation, load exported
host/cabin and player-couple saves, verify child/social-page names and hearts,
interact with each parent/farmhand, check retained hats, sleep/save/reload, and
verify Undo/export restores the original child and progress. No physical-device,
screen-reader or in-game pass is implied by component/codec tests. Check each age
boundary, sprite/gender/skin changes, hats, a younger age with explicit hat removal,
and sibling beds across a day transition.

### Inspecting game assemblies

The standalone .NET CLI under `tools/game-data` inspects XML serialization
metadata, compares catalogs with saves, and generates typed TypeScript XML codecs.
See [game data tooling](tools/game-data/README.md) for setup, commands, input storage,
and validation limits. Asset extraction and catalog generation use `tools/xnbhack`
as described above.

The production editor imports the committed codec in `generated/save-format/save.ts`,
an entry module over one module per CLR namespace in `generated/save-format/save/`.
Regenerate it with `vpr game-data:generate --output generated/save-format/save.ts`.
Its browser runtime lives in `src/lib/save-format`; game assemblies are needed only
for regeneration, not ordinary builds. Editor models use plain arrays, dictionary
entries, null slots, and exact 64-bit integer values rather than XML wrappers.

### Reading the Save File

The save format is somewhat inconsistent (in structure and consistency). My recommendation is to use a website/tool to format the save file into something more readable, then use a text editor to search for the data you need. [Here is a tool for that](https://jsonformatter.org/xml-parser).

## Making Changes

If you want to make a contribution, just make a pull request.

### Code Style

Follow the explanatory-comment and readability requirements in [AGENTS.md](AGENTS.md).
Comments should describe the intended progression and assumptions so reviewers can
compare the implementation against that intent. Prefer expanded Svelte markup.
The v2 application editor and comparison UI use whitespace-insensitive HTML
formatting to keep tag delimiters readable. Keep Svelte control-flow blocks
and their elements on separate lines; use explicit spaces where inline whitespace
is meaningful.

Vite+ supplies the development server, production build, Vitest, Oxlint, and
Oxfmt through its local `vp` command. Use `vp dev` and `vp build` directly,
`npm test` for the default suite, and `vpr lint` for both lint passes. Run `vp fmt --write .` to format
TypeScript, Svelte, styles, and documentation, or `vp fmt --check .` to verify
formatting. Generated game data and assets are excluded. Linting and formatting
policies live in `config/lint.ts`, `config/rsvelte/lint.json` and `config/format.ts`.
The root `vite.config.ts` combines them with the app and asset setup in
`config/app.ts`, task definitions in `config/tasks.ts` and Vitest projects in
`config/test.ts`.

Correctness, suspicious-code and performance rules fail linting. Additional rules
require explicit boolean intent, checked type boundaries, exhaustive switches,
typed test doubles and an acyclic runtime import graph. Use runtime guards for
unknown imported data; do not replace a reported assertion with a double cast.
Where a codec or compatibility boundary establishes a type the checker cannot
recover, keep the exception local and explain the proof. Unused suppressions and
lint warnings fail checks. Ordered awaits, mutation of owned arrays and immutable
projection copies remain valid; those are ownership decisions, not syntax bans.

Compiler checks also require explicit subclass overrides, complete return paths,
and non-falling-through switches. Exact optional properties distinguish an
omitted field from a present `undefined` value: serialized removals use deletion,
while resettable UI state explicitly permits undefined where that is its contract.
Access unknown extension dictionaries with brackets so they remain visibly
distinct from declared saved fields. Do not widen every optional field merely to
silence the checker.

Oxfmt orders imports by built-in, external, internal and relative sources.
Use `import type` when a declaration contains only types. Inline `type` specifiers
belong in declarations that also import runtime values; otherwise
`verbatimModuleSyntax` can preserve an empty runtime import and introduce cycles.
`$lib/`, `$types/`, `$generated/` and `$app/` are internal prefixes. Oxlint sorts
names inside declarations and checks duplicate imports. Comments partition
intentional import sections. Bare side-effect imports retain their relative
order, but value imports can move across them: preserve initialization-sensitive
sections with comments and review CSS ordering when moving imports. Expanded
markup uses one attribute per line in the existing whitespace-insensitive Svelte
scopes; other components retain their rendered whitespace semantics.

Vitest requires assertions to execute, including assertions inside Effect
generators. Prefer a failing assertion which narrows a result before inspecting
its payload, typed mocks of the replaced function, and an expected error class or
message in throw checks. Tests intentionally constructing incomplete saves
use the typed fixture helpers; malformed fixtures must remain visibly intentional.

The generated item and texture catalogs have explicit ambient entry contracts in
`src/types/item-catalog.d.ts`. These describe trusted generator output, not
validation of arbitrary user input. Family-specific consumers still narrow the
item discriminator before accessing subtype fields.

`vpr check` runs linting and Effect-patched tsrs checks for the app, tests,
and tooling, including Svelte components. Run
`npm test` to execute the test suite. Use `vpr check:types` or
`vpr check:tooling` for the individual app and tooling scopes.
`check:tooling` also checks `config/tsconfig.tools.json`, which owns Node
browser-automation scripts and their explicitly typed page callbacks.
The separate TypeScript configurations keep browser globals
from silently acquiring Node declarations from test or build code. The root
`tsconfig.json` is an empty solution that lets editors discover the app, tests
and tooling projects. Keep `tsconfig.app.json` and `tsconfig.tests.json` at
the repository root so both projects resolve the same component paths. Run
`vpr check:asset-dump` and `vpr test:asset-dump` for the .NET generator;
these use synthetic fixtures and require no game installation.

Game-data codec fixtures are committed. Their maintained consumers participate in
ordinary linting and tooling type checks without .NET or a generation step.
`vpr test:game-data` exercises the codecs using Node alone. After changing the
compiler or catalog fixtures, run `vpr game-data:fixtures` to refresh the codec
fixtures; `vpr check:game-data:fixtures` verifies that they match the generator
without overwriting them. These maintenance commands and
`vpr test:game-data:compiler` require the .NET 10 SDK. Generated fixture source
is excluded from linting and formatting, while its types are checked.

Dependency installation configures Vite+ and patches the compiler integrations
with Effect language service support. Install the recommended VS Code extensions
and select the workspace TypeScript SDK in `node_modules/tsrs/tsdk`.
The Svelte extension uses `@sveltejs/ts-content-mapper` to check components
in the app and test projects with TypeScript 7.1. When changing
Effect code, also inspect the complete diagnostic stream:

```bash
vpr effect:diagnostics:tests
vpr check
npm test -- tests/engine
```

Warnings and suggestions need contextual review: application boundaries may
legitimately run Effects, and Atom integrations use unstable APIs. Errors fail
checks; suggestions are shown by the diagnostic command without turning every
stylistic preference into a compiler failure.

The editor lives in `src/lib/editor`. Domain views separate saved representations
from UI components. Independent edits publish valid changes immediately and group
text/number gestures into one Undo entry ending on blur; explicit drafts coordinate
consequences. Fallible work uses Effect; expected failures remain typed and defects
reach the shared reporting boundary. Keep projections pure and preserve unknown
saved data. Use existing field/controller and transaction helpers.

See [test commands and ownership](tests/README.md).

The app and its component tests share one npm installation because they use the
same application aliases and runtime dependencies. Separate tsconfigs provide
the required type boundaries without introducing packages solely for checking.
Engine contracts in `tests/engine` run in the root Vitest Node project, including
tests that use the Effect test adapter and real Node worker threads.

### Svelte checker compatibility

The editor and Effect’s tsrs use the same Svelte content mapper. Only app and
test checks pass `--runExternalCode` to launch it. Its file patterns limit
checking to our components so dependencies keep their own compiler settings.
rsvelte handles template linting and treats compiler warnings as errors.

TypeScript 6 supplies SvelteKit's JavaScript API for route type generation.
Effect's patch command uses the separate `@typescript/native` installation.
Use `vpr lint:oxlint` to select Effect's type-aware backend. When updating
Vite+, check that its Oxlint version is supported by `@effect/tsgo` and that
npm resolves one copy of Vite and Vitest. The Oxfmt override keeps formatting
on the 0.78 series because the 0.82 Linux x64 binary crashes on older CPUs.

### Toolchain timings

Run `vpr benchmark:toolchain /tmp/stardew-toolchain-benchmark` to record
sequential wall times and command logs. The test probe uses the same 34 tests and
two workers on both revisions. A separate `test-full-save` probe exercises the
public-save import/export preservation cases with one worker. It uses each
revision’s editor codec and is unsuitable for like-for-like toolchain comparisons
across the legacy editor’s retirement. Fixed worker counts
control these measurements only; regular test runs use Vitest's default concurrency.
The native and Svelte probes check both app and test scopes, with Node tooling
also included in the native probe.

For a revision without the harness, copy `scripts/benchmark-toolchain.mjs` outside
the checkout, install that revision with `npm ci`, and invoke the copy with Node
from the repository root. Use clean checkouts without a local
`.env.sentry-build-plugin`; the harness clears `SENTRY_AUTH_TOKEN` so authenticated
uploads do not affect build timings. Filesystem caches are not cleared. Each
command gets one local observation, not a statistical performance claim.
Committed observations and the compared revisions are in
[`benchmarks/toolchain.json`](benchmarks/toolchain.json). Those original observations
predate the `test-full-save` probe and do not establish codec performance parity.
The original artifact's `environment.node` records only the harness launcher's
version; child runtimes were not captured, so it does not establish that both
revisions ran every command on the same Node version. Vite+ can select a managed
Node independently of the launcher.

New harness results record `launcherNode`, actual per-command `nodeProcesses`,
and deduplicated `selectedNodes`, alongside revision, dirty-tree state and
CPU/memory metadata. A small Node startup preload writes each command's
`*.nodes.jsonl` journal; timings include that instrumentation overhead, while
journal parsing and log publication occur afterward. Existing `NODE_OPTIONS` are
preserved. Missing or unreadable provenance is reported and makes the harness
exit unsuccessfully; it never substitutes the launcher's version for a child.

### Native structured cloning

The browser baseline includes Safari/iOS 15.4 and native `structuredClone`.
`npm ci`/`npm install` runs `patch-package --error-on-fail` to apply
`patches/core-js+3.51.0.patch`, adjusting core-js 3.51.0's
replacement policy: lack of proposed AggregateError serialization alone must not
replace native cloning. Loss of core-js-added DOMException stacks is also accepted.
Ordinary Error stacks, DOMException types/shared references, and the missing-native
fallback remain checked. Automatic polyfill selection stays enabled.
Core-js is pinned to the reviewed version. Patch application failures fail installation;
review and regenerate the patch when upgrading core-js. Regression tests exercise
both the direct copy and the copy Vite resolves, so a future nested installation
cannot silently bypass the policy. Do not remove the patch without checking the
generated production polyfills.

## Source layout

- `src/routes/editor`: SvelteKit pages that mount editor panels. Older public URLs
  are served by bookmark redirects.
- `src/lib/editor`: features own their panels, projections, commands, and data.
  Shared editor code lives in `session` (state and transactions), `files` (import,
  export, validation, and backups), `fields` (field bindings and controls), and
  `workspace` (the editor shell).
- `src/lib/save-format`: XML runtime for the generated save codec.
- `src/lib/ui`: reusable controls, artwork, frames, and viewport primitives.
- `src/lib/game`: game-domain constants and helpers shared across features,
  such as the item catalog's coded values.
- `src/types`: type declarations for generated resources and the item catalog
  (`$types/`).
- `tools/xnbhack`: game-data extraction and catalog generation.
- `generated`: committed game-data output.

Use UI-friendly immutable domain views rather than exposing raw save records to
components. Preserve unfamiliar imported data and validate each supported mutation
without normalizing unrelated records. File scopes own subscriptions and queued
commands; unmount consumers before releasing their registry.

## Game assets

Game-derived output belongs in `generated` or `static/assets`. Avoid committing
unchanged source game assets so they can be removed if required. Attribution and
use constraints belong with the maintained assets, not migration reports.

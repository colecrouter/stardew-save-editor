# Asset extraction

Initialize the pinned source dependency from the repository root:

```bash
git submodule update --init --recursive tools/xnbhack/upstream
```

Set `STARDEW_GAME_PATH` to a vanilla installation containing `Stardew Valley.dll`,
then run `vpr dump`. The default destination is `.cache/xnbhack/resources`,
which `vp dev` reads. Set `STARDEW_RESOURCE_PATH` for both commands to use another
directory. `vpr dump --output <new-directory>` overrides the export destination
for a single run.

The destination contains `generated/` catalogs and `static/assets/` textures
from the game installation. Raw unpacked files are temporary. The checkout’s
save codec and other separately maintained files stay in the
checkout. Use a new destination when exporting another version. The exporter
publishes the directory after both generated trees are complete.

`vpr build:game-resources` creates a temporary game export for the static
build and cleans it up afterward. On a headless Linux host, run the combined command under `xvfb-run -a`.

## Encrypted resource archives

Pass a public [age](https://github.com/FiloSottile/age) recipient and a fresh
archive path:

```bash
vpr dump --archive .cache/xnbhack/game-resources.tar.gz.age --recipient age1…
```

The first encrypted export downloads a pinned age release for the host platform
and verifies its SHA-256. Later exports reuse the verified download under
`.cache/xnbhack/tools/age`. The exporter streams the standalone payload through
tar and gzip into that executable.
It publishes the archive after encryption succeeds and prints the ciphertext
SHA-256 for the release pin. The archive opens to `generated/` and
`static/assets/` at its root. The private identity belongs with whoever
decrypts the archive. For a local round trip, use an age-compatible CLI to
decrypt and extract into a new directory, then point `STARDEW_RESOURCE_PATH`
at it.

```bash
mkdir restored-resources
age --decrypt --identity /path/to/identity.txt .cache/xnbhack/game-resources.tar.gz.age \
  | tar -xz -C restored-resources
```

## Publishing a resource bundle

Use an existing GitHub Release and authenticate the GitHub CLI with access to
upload its assets. Use a release tag specific to the bundle revision, for
example `game-assets-1.6.15-r1`.

```bash
vpr assets:publish --tag game-assets-1.6.15-r1 --game-version 1.6.15
```

The task reads the public key from `game-resources.age-recipient`. For a key
override, use `--recipient` or set `AGE_RECIPIENT`. The matching private identity
is stored as `AGE_IDENTITY` in the `github-pages` environment.

The task exports and encrypts the bundle, uploads it, and checks the SHA-256
reported by GitHub. It writes `game-resources.lock.json` locally for review after
the checksum matches. The game version records the installation used for the
export. The pin also records the repository, release tag, filename, and hash.

The repository defaults to the one selected by `gh`. Use `--repo <owner/repo>`
to select it explicitly. If upload is interrupted, retry with the same tag
and game version and pass `--archive <path>` from the error. This reuses the local
encrypted file. A release asset with the same hash can be reused for a retry.
Use a new release tag for changed archive contents.

## Restoring a resource bundle

With `AGE_IDENTITY` set to the private age identity text, run:

```bash
vpr assets:restore
vp dev
```

The task reads `game-resources.lock.json`, downloads the exact release asset
with `gh`, verifies its SHA-256, and restores it to `.cache/xnbhack/resources`.
Use `--output <new-directory>` or set `STARDEW_RESOURCE_PATH` to choose another
destination. Use `--archive <file>` to verify and restore an existing download,
or `--pin <file>` to select another pin.

Pages uses this task when the checkout contains a pin. Configure `AGE_IDENTITY`
as a secret on the `github-pages` environment. The restore tooling uses .NET 8
and the cached age download. Pages builds from a fresh runner directory so
a partial restore cannot be mistaken for a completed export. Dispatch the Pages
workflow against a trusted branch with **Verify the pinned bundle without
publishing to Pages** enabled to exercise the same restore and build without
uploading a site. The Pages environment currently allows only `main`. Testing
a feature branch with the real bundle requires granting that branch access to
the environment first.
[Pages workflow](../../.github/workflows/pages.yml)

## Exporter setup and internals

The tool calls XnbHack directly and performs all catalog
transformations in C#. There is no Node launcher or second generation process.

This requires the .NET 8 SDK (or a newer SDK plus the .NET 8 runtime) and a graphics
display. Windows needs Developer Mode or permission to create symbolic links for
the temporary Content link. On headless Linux, run the command through
`xvfb-run` with Mesa installed.
The integration calls XnbHack's API directly; it does not launch its CLI, SMAPI,
or installed mods.

The project references game assemblies in place and restores the toolkit from
`Pathoschild.Stardew.ModBuildConfig` without importing its mod build targets.
The toolkit's HTTP dependency is explicit because game startup scans loaded
assemblies, including toolkit types unused by the unpacker. The TMX writer uses
upstream's .NET Framework package; its NU1701 compatibility warning is expected.

XnbHack's progress callback redirects output into a temporary workspace and
detects failures. Unsupported shader assets are copied as XNB; other failures
stop generation. `--clean` is deliberately not used: code generation expects all
JSON fields, including defaults. Complete exports are transformed in the workspace
before publication. With `--checkout`, the dump replaces the checkout’s
`content`, `generated` and `static/assets` together and rolls back if publication fails. Existing sibling output such as the typed save
codec under `generated/save-format` is preserved. The temporary `Content` link in
the host's build output is removed afterward; no files are installed into the game.

The dump compiles each supported vanilla farm layout, including the four
composed greenhouse variants, into `generated/farm-map-art-<layout>.json`.
The viewport loads one layout module and requests its PNG tilesheets from
`static/assets/farm-maps`, which also holds the world sprites. The TMX inputs
stay in the unpacked workspace. The dump generates `generated/farm-map-rules.json`
from the same layouts for placement checks in the viewport and save commands.
The dump also projects the standard flooring atlas corners
into `generated/floor-swatches.json`, which the Locations view loads with its
code. The source `Data/FloorsAndPaths.json` stays in the unpacked workspace. The
`$resources/floor-swatches` import resolves to that output in the app and to a synthetic
catalog in Vitest and fixture builds. Type checking uses the shared declaration
when the generated file is absent. Pages always uses the export pinned in
`game-resources.lock.json`.

The [upstream submodule](https://github.com/Pathoschild/StardewXnbHack) is pinned to
`e0b5d500bb8cb058c05325d1c6994765f7571256` (1.1.2). Its MIT license is in
`upstream/LICENSE`. We compile the unpacker sources in our project rather than
building its SMAPI-dependent project. App builds and fixture-based asset tests
do not require the submodule, so their CI checkouts can remain unchanged.

To update, check out the reviewed upstream commit in `upstream`, then commit the
changed Git submodule pointer in this repository. Verify the host build and the
JSON, PNG and TMX outputs before accepting an update; our output redirection also
uses upstream's internal `UnpackContext`. Formatting and linting exclude the
submodule so our tooling does not modify upstream source.

The generator is split by domain: `CatalogGenerator` coordinates item catalogs,
`ArtisanCatalog` derives preserved goods, `GiftCatalog` applies gift precedence,
`QuestCatalog` resolves recipes and quest tokens, and `WorldCatalog` handles
buildings, textures and map weather contexts. `PetCatalog` extracts pet appearance
pairs and their icon rectangles. `vpr test:asset-dump` tests the
production code using language-neutral regression fixtures and filesystem
publication scenarios without a game installation.

The item export keeps identity, sprite geometry and editing metadata in
`generated/iteminfo.json`. English uses the unsuffixed game tables. The extractor
discovers localized variants from the installed `Strings/Objects.*.json` tables
and writes `item-names-<language>.json` and `item-descriptions-<language>.json`.
English outputs use the same `-en.json` suffix as other English catalogs.
Both lookups join game type, ID and stable lookup name so duplicate names and
flavored variants keep the correct text.

The editor requires both catalogs for every language in `src/lib/i18n/languages.ts`.
Vite imports the export directly, including lazy chunks for any extra languages.
Run a fresh export if a required catalog is missing. Inventory requests names
and descriptions independently on demand. The build requires matching keys and
nonblank values across supported languages. Each view requests only the selected
language.
The resource owners in `item-names.svelte.ts` and
`item-descriptions.svelte.ts` share requests and use synthetic catalogs in tests.

Location labels use the same suffix discovery on `Strings/StringsFromCSFiles`.
The export writes `location-names-<language>.json` keyed by vanilla location ID.
It resolves `Data/Locations` display tokens and supplements selected locations
with standalone labels from the UI, building and world map tables. Labels that
require live save data stay out of the export. The build requires matching
location keys and nonblank values for every supported language. The editor
preserves unknown IDs.

Every supported language other than English also needs the `achievement-text`,
`building-text`, `bundle-names`, `qi-text` and `quest-text` overlays. These
tables may omit unchanged text. The editor uses the source catalog for those
entries.

The extractor also writes new-item defaults, including prices, to
`generated/item-construction.json`. The reactive construction class owns the
`$resources/item-construction` import. It supplies the resolved lookup to the
picker factory and building commands. Buildings and
Locations start loading it for choices that install interior items. Commands
require it before applying those edits, and upgrade replay uses the same
resolved lookup. Existing equipment, sprites, item properties and shared
placement rules use the ordinary metadata and saved values. The extractor
checks every published item identity and preserved ingredient reference.
Editor tests exercise construction and presentation with synthetic catalog rows.

## Pet appearance assets

The normal dump reads `Data/Pets` and emits `generated/pets.json`, while
The forecast uses crops from the exported cursor atlases. The standing farmer
preview uses body, arms, shoes, and eye layers split from the game's male and
female textures while the unpacker has access to its graphics device.

`WorldCatalog` copies `Cursors.png` and `Cursors_1_6.png`. The catalog includes
all cat, dog and turtle breeds independently of starter/adoption eligibility.
Breed IDs remain opaque strings. The exporter checks every icon rectangle
against the copied sheets before publication. Fixture cases exercise the
extractor, and application tests use a synthetic pet catalog.

The initial pet lookup and new cursor sheet came from pinned unmodified 1.6.15
[data](https://github.com/wsir78933-rgb/stardew-planner/blob/984ba4a77ace42ec5c3dbf0b75ea23472b6f9b6d/public/game-assets/1.6.15/data/Pets.json)
and [sheet](https://github.com/wsir78933-rgb/stardew-planner/blob/984ba4a77ace42ec5c3dbf0b75ea23472b6f9b6d/public/game-assets/1.6.15/tilesheets/Cursors_1_6.png)
mirrors. Game-derived data and artwork belong to ConcernedApe and follow the
repository's [game-asset policy](../../README.md#legal).

## Farmer appearance

The dump captures appearance data while XnbHack's temporary game is running and
writes `generated/farmer-appearance.json`. It probes a fresh farmer's accessory
picker and the renderer's
tint and layer flags for each atlas slot, so a game update can expose an existing
spare slot without changing the texture size. The editor keeps imported atlas
slots renderable even when the game's picker skips them.

The same probe exports the selectable hairstyle order, front-facing crops and
covered styles from the game's hair APIs and `Data/HairData`. Covered-only IDs
remain available to the renderer. The dump publishes any sheets referenced by
those crops. It also samples the game textures for skin and shoe palettes and
reads the renderer's hat offsets and empty-slot clothing indices. Both editor
pickers and the standing preview consume the resulting catalog.

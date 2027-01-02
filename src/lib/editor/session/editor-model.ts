import {
	Cause,
	Effect,
	Exit,
	Fiber,
	type JsonPatch,
	Layer,
	Option,
	Result,
	Scope,
	Stream,
} from "effect";
import * as Atom from "effect/reactivity/Atom";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";
import { derived, type Readable } from "svelte/store";

import {
	type AppearanceView,
	readAppearances,
} from "../appearance/appearance-operations.ts";
import {
	type CalendarViewState,
	readCalendarView,
} from "../calendar/calendar-document.ts";
import {
	type CalendarEventContext,
	readCalendarEventContext,
} from "../calendar/calendar-events.ts";
import { setCalendarDate } from "../calendar/calendar-operations.ts";
import {
	forcedWeather,
	type GameDate,
	greenRainDay,
	MAX_YEAR,
	nextDay,
	SEASONS,
	seasonWeathers,
	type WeatherId,
	weatherLabel,
} from "../calendar/calendar.ts";
import {
	type CharacterView,
	readCharacters,
} from "../character/character-operations.ts";
import { springBundleView } from "../community/bundle-operations.ts";
import {
	type CommunityView,
	readCommunity,
} from "../community/community-data.ts";
import {
	type EventFarmerView,
	readEvents,
} from "../events/event-operations.ts";
import { type ChildView, readChildren } from "../family/children-data.ts";
import { type BuildingsView, readBuildings } from "../farm/building-data.ts";
import { type FarmView, readFarmSettings } from "../farm/farm-operations.ts";
import {
	type FarmerRosterView,
	readFarmerRoster,
} from "../farmers/farmer-roster-data.ts";
import { readFarmerChoices } from "../farmers/farmer-selection.ts";
import type { EditGesture } from "../fields/edit-gesture.ts";
import { type Field, FieldValidationError } from "../fields/field.ts";
import type { SaveReport } from "../files/save-diagnostics.ts";
import { SaveProcessor } from "../files/save-processing.ts";
import { inspectSave } from "../files/save-validation.ts";
import type { InventorySlotRequest } from "../inventory/inventory-lifecycle.ts";
import type { InventoryMoveRequest } from "../inventory/inventory-movement.ts";
import type { InventoryEdits } from "../inventory/inventory-operations.ts";
import {
	type ChestProjection,
	type InventoryView,
	projectChests,
	readBackpacks,
} from "../inventory/inventory-views.ts";
import {
	type ItemMetadata,
	itemMetadataResource,
} from "../inventory/item-metadata.ts";
import { readLocations } from "../locations/inspection.ts";
import { type PetView, readPets } from "../pets/pet-data.ts";
import { readProgressCollections } from "../progress/progress-collections.ts";
import type { ProgressView } from "../progress/progress-data.ts";
import { progressDiagnosticsResource } from "../progress/progress-diagnostics.ts";
import {
	readRecipes,
	type RecipeFarmerView,
} from "../progress/recipe-operations.ts";
import {
	type QiOrderSnapshot,
	readQiOrderSnapshot,
} from "../quests/qi-order-operations.ts";
import {
	type QuestFarmerView,
	readQuestJournals,
} from "../quests/quest-operations.ts";
import {
	readRelationships,
	type RelationshipFarmerView,
} from "../relationships/relationship-operations.ts";
import { projectReview } from "../review/review-projection.ts";
import type { CommandResult } from "./command-result.ts";
import type { MutationError, MutationRequest, SaveDocument } from "./domain.ts";
import {
	type HistoryLimits,
	type HistorySession,
	type HistoryState,
	makeHistorySession,
} from "./history.ts";
import { immutableView, type ImmutableView } from "./immutable-view.ts";
import { SessionRejected } from "./mutation-error.ts";
import { type NoticeIssue, noticeIssues } from "./notice-issues.ts";
import { nonemptyText, record } from "./plain-data.ts";
import { prepareProjectionResources } from "./projection-resources.ts";
import type { ReviewJournal } from "./transaction-annotations.ts";
import type { TransactionDraft } from "./transaction-draft.ts";

export { SaveExportRejected } from "../files/save-processing.ts";

const resources = { models: 0, registries: 0, streams: 0 };
export const editorResources = () => ({ ...resources });
/** Successful move completion, captured from that commit before later queued commands run. */
export interface InventoryMoveReceipt {
	readonly ownerId: string;
	readonly entityId: string;
}
/** Successful add/remove completion, pairing the retired handle with its committed replacement. */
export interface InventoryReplacementReceipt {
	readonly ownerId: string;
	readonly previousEntityId: string;
	readonly entityId: string;
}

export interface WeatherChoice {
	id: string;
	label: string;
	allowed: boolean;
}
// Optional presentation members may be omitted or explicitly unavailable.
// These transient projections do not encode presence of serialized save fields.
interface EditorViewData {
	readonly revision: number;
	readonly bundle: ReturnType<typeof springBundleView>;
	readonly calendar: CalendarViewState;
	readonly calendarEventContext: CalendarEventContext;
	readonly farm: FarmView;
	readonly buildings: BuildingsView;
	readonly pets: PetView[];
	readonly community: CommunityView;
	readonly farmerRoster: FarmerRosterView;
	readonly backpacks: readonly InventoryView[];
	readonly chests: readonly InventoryView[];
	readonly characters: CharacterView[];
	readonly farmerChoices: ReturnType<typeof readFarmerChoices>;
	readonly recipes: RecipeFarmerView[];
	readonly progressCollections: ReturnType<typeof readProgressCollections>;
	readonly locations: ReturnType<typeof readLocations>;
	readonly events: EventFarmerView[];
	readonly questJournals: QuestFarmerView[];
	readonly qiOrders: QiOrderSnapshot;
	readonly appearances: AppearanceView[];
	readonly relationships: RelationshipFarmerView[];
	readonly children: ChildView[];
	readonly greenRain: number;
	readonly todayOptions: WeatherChoice[];
	readonly tomorrowOptions: WeatherChoice[];
	readonly todayReason?: WeatherId | undefined;
	readonly tomorrowReason?: WeatherId | undefined;
	readonly canUndo: boolean;
	readonly canRedo: boolean;
	readonly retainedBytes: number;
	readonly dropped: number;
	readonly entries: {
		id: number;
		label: string;
		compact: boolean;
		applied: boolean;
		paths: string[];
		annotations: HistoryState["entries"][number]["annotations"];
	}[];
	readonly net: JsonPatch.JsonPatch;
	readonly farmerId: string;
	readonly backpackSize: number;
}

/** Component-facing committed values; all nested data is immutable. */
export type EditorView = ImmutableView<EditorViewData>;

// Build the feature projection from committed state only. Form drafts never
// enter this function, and projection must not normalize the imported document.
function project(
	state: HistoryState,
	includeProofs: boolean,
	chests: readonly InventoryView[],
	locations: EditorView["locations"],
	catalog: ItemMetadata | undefined,
): EditorView {
	const game = state.document.SaveGame;
	if (!Number.isFinite(game.year) || !Number.isFinite(game.dayOfMonth))
		throw new Error("The save has no readable calendar date.");
	const calendar = readCalendarView(game);
	const day = greenRainDay(
		calendar.date.year,
		Number(game.uniqueIDForThisGame),
		game.useLegacyRandom === true,
	);
	// Weather constraints belong to the date being edited: tomorrow can cross a
	// season or year boundary. Keep an unknown imported choice visible rather than
	// silently replacing it with the first vanilla option.
	const options = (tomorrow: boolean) => {
		const date = tomorrow ? nextDay(calendar.date) : calendar.date;
		const fixed = forcedWeather(
			date,
			calendar.daysPlayed + (tomorrow ? 1 : 0),
			greenRainDay(
				date.year,
				Number(game.uniqueIDForThisGame),
				game.useLegacyRandom === true,
			),
		);
		const current = tomorrow ? calendar.tomorrow : calendar.today;
		const ids = new Set<string>([
			current,
			...seasonWeathers(date.season),
			...(fixed ? [fixed.weather] : []),
		]);
		return {
			reason: fixed?.weather,
			values: [...ids].map((id) => ({
				id,
				label: weatherLabel(id),
				allowed: fixed
					? id === fixed.weather
					: seasonWeathers(date.season).some((weather) => weather === id) ||
						id === current,
			})),
		};
	};
	const today = options(false),
		tomorrow = options(true);
	// Review payloads may share owned patch/document branches internally. Copy
	// these narrow descriptors together before immutable UI publication freezes
	// them. Only review descriptors and their actual patch payloads cross this copy.
	const review = structuredClone({
		entries: state.entries.map((entry, index) => ({
			id: entry.id,
			label: nonemptyText(entry.intent.label) ?? "Unlabelled changes",
			compact: entry.intent.review === "compact",
			applied: index < state.cursor,
			paths: entry.forward.map((patch) => patch.path),
			annotations: entry.annotations,
		})),
		// Baseline comparison survives undo-history eviction and exposes actual
		// document writes even if an operation supplied an incomplete receipt.
		net: state.net,
	});
	// Reuse recipe projections for diagnostics rather than rebuilding their dictionaries.
	const recipes = readRecipes(state.document);
	return {
		revision: state.revision,
		bundle: includeProofs
			? springBundleView(state.document)
			: {
					supported: false,
					completed: false,
					rewardAvailable: false,
					reason: "",
				},
		calendar,
		calendarEventContext: readCalendarEventContext(state.document),
		farm: readFarmSettings(state.document),
		buildings: readBuildings(state.document),
		pets: readPets(state.document),
		community: readCommunity(state.document),
		farmerRoster: readFarmerRoster(state.document),
		backpacks: readBackpacks(state, catalog),
		chests,
		characters: readCharacters(state.document),
		farmerChoices: readFarmerChoices(state.document),
		recipes,
		progressCollections: readProgressCollections(state.document, recipes),
		locations,
		events: readEvents(state.document),
		questJournals: readQuestJournals(state.document),
		qiOrders: readQiOrderSnapshot(state.document),
		appearances: readAppearances(state.document),
		relationships: readRelationships(state.document),
		children: readChildren(state.document, catalog),
		greenRain: day,
		todayOptions: today.values,
		tomorrowOptions: tomorrow.values,
		todayReason: today.reason,
		tomorrowReason: tomorrow.reason,
		canUndo: state.cursor > 0,
		canRedo: state.cursor < state.entries.length,
		retainedBytes: state.retainedBytes,
		dropped: state.dropped,
		entries: review.entries,
		net: review.net,
		farmerId: String(state.document.SaveGame.player.UniqueMultiplayerID),
		backpackSize: includeProofs
			? state.document.SaveGame.player.items.length
			: 0,
	};
}

// Draft fields intentionally retain strings, including blank/invalid input. Only
// submission converts them to a complete validated game date.
export const parseDateDraft = Effect.fn("Draft.parseDate")(function* (
	text: string,
) {
	// Malformed JSON is invalid input; unrelated parser defects retain their cause.
	// Keep parsed input unknown until the checks below validate its fields.
	const input: unknown = yield* Effect.sync((): unknown =>
		JSON.parse(text),
	).pipe(
		Effect.catchDefect((cause) =>
			cause instanceof SyntaxError
				? Effect.fail(
						new FieldValidationError({ message: "Enter a valid date." }),
					)
				: Effect.die(cause),
		),
	);
	if (!record(input))
		return yield* new FieldValidationError({ message: "Enter a valid date." });
	const raw = input;
	const integer = (value: unknown) =>
		typeof value === "string" && /^\d+$/.test(value)
			? Number(value)
			: Number.NaN;
	const year = integer(raw["year"]),
		day = integer(raw["day"]);
	const season = SEASONS.find((candidate) => candidate === raw["season"]);
	if (
		!Number.isSafeInteger(year) ||
		year < 1 ||
		year > MAX_YEAR ||
		!Number.isInteger(day) ||
		day < 1 ||
		day > 28 ||
		!(season !== undefined)
	)
		return yield* new FieldValidationError({
			message: `Choose Year 1–${MAX_YEAR}, a season, and Day 1–28.`,
		});
	return { year, day, season };
});
export const formatDateDraft = (date: GameDate) =>
	JSON.stringify({
		year: String(date.year),
		season: date.season,
		day: String(date.day),
	});

// Only projected values enter Atom. No full save document or writable atom is
// exported to views. Closing the scope clears both the engine and registry.
export const makeEditorModel = (
	session: HistorySession,
	processor: SaveProcessor["Service"],
	options: {
		includeProofs?: boolean | undefined;
		initialItemMetadata?: ItemMetadata;
		validateExport?: boolean | undefined;
	} = {},
	importValidation?: SaveReport,
) =>
	Effect.gen(function* () {
		// Required game rules must be available even for the first publication.
		// Optional item metadata can refresh the same revision as panels need it.
		yield* Effect.promise(prepareProjectionResources);
		let catalog = options.initialItemMetadata;
		// Capture the session scope and services once at the application boundary.
		// UI promises run child fibers here so closing the file interrupts owned work.
		const scope = yield* Effect.scope;
		const context = yield* Effect.context<Scope.Scope>();
		const runWithContext = Effect.runPromiseWith(context);
		const runExitWithContext = Effect.runPromiseExitWith(context);
		// Retained UI handles must become inert after close and release their engine
		// reference; rejecting later commands alone would still retain the save.
		let engine: HistorySession | undefined = session;
		let closed = false;
		let acceptingCommands = true;
		// One current chest-view generation belongs to this file. Replacement
		// releases removed/rebuilt descriptors, and session closure clears it.
		let chestCache:
			| { revision: number; projection: ChestProjection }
			| undefined;
		// Initialize cached reads before registering cleanup, so a failed
		// initial projection can release the same resources as normal closure.
		let progressRequest:
			| {
					revision: number | undefined;
					promise: Promise<ImmutableView<ProgressView>>;
			  }
			| undefined;
		yield* Effect.acquireRelease(
			Effect.sync(() => {
				resources.models++;
			}),
			() =>
				Effect.sync(() => {
					closed = true;
					engine = undefined;
					resources.models--;
				}),
		);
		let registry: AtomRegistry.AtomRegistry | undefined =
			yield* Effect.acquireRelease(
				Effect.sync(() => {
					resources.registries++;
					return AtomRegistry.make({ defaultIdleTTL: 0, timeoutResolution: 1 });
				}),
				(value) =>
					Effect.sync(() => {
						value.set(viewAtom, undefined);
						value.dispose();
						registry = undefined;
						chestCache = undefined;
						progressRequest = undefined;
						resources.registries--;
					}),
			);
		// Keep projections while panels have no consumers. Registry disposal, rather
		// than temporary unmounting, defines their lifetime within this session.
		const viewAtom = Atom.make<EditorView | undefined>(undefined).pipe(
			Atom.keepAlive,
		);
		// Publish the lookup used by the view so independently derived labels refresh too.
		const itemMetadataAtom = Atom.make<ItemMetadata | undefined>(
			undefined,
		).pipe(Atom.keepAlive);
		const selectedFarmerAtom = Atom.make<string | undefined>(undefined).pipe(
			Atom.keepAlive,
		);
		// Handles contain no save data. A WeakMap limits their authority to the
		// model that allocated them without retaining unmounted field instances.
		const gestures = new WeakMap<EditGesture, string>();
		let nextGesture = 0;
		const pendingAtom = Atom.make(0).pipe(Atom.keepAlive);
		// Notifications belong to the session boundary, not individual features.
		// Features send finished text in the language active at that moment. The
		// session's own failures add an issue, which the presenter can translate.
		// The toast presenter masks the text in replay.
		type NoticeKind = "success" | "info" | "warning" | "error";
		type Notice = {
			id: number;
			message: string;
			issue: NoticeIssue | undefined;
			kind: NoticeKind;
			historyId: number | undefined;
		};
		const noticeAtom = Atom.make<readonly Notice[]>([]).pipe(Atom.keepAlive);
		let noticeId = 0;
		const showNotice = (
			message: string,
			kind: NoticeKind,
			issue?: NoticeIssue,
		) => {
			if (closed || !registry) return;
			// Each action gets its own card and timer, even when its message matches.
			// The presenter sets aside older cards until it has room to show them.
			const id = ++noticeId;
			const historyId =
				kind === "success"
					? registry.get(viewAtom)?.entries.findLast((entry) => entry.applied)
							?.id
					: undefined;
			registry.set(noticeAtom, [
				...registry.get(noticeAtom),
				{ id, message, issue, kind, historyId },
			]);
			return id;
		};
		// Commands and the file-owned observer share one defect reporter. A failed
		// observer cannot safely retry arbitrary projection code; tell the owner to
		// reopen rather than silently leaving a permanently stale screen.
		const reportCause = (cause: Cause.Cause<unknown>, issue?: NoticeIssue) => {
			if (Cause.hasInterruptsOnly(cause)) return;
			console.error("V2 command defect", Cause.pretty(cause));
			if (issue !== undefined) showNotice(noticeIssues[issue], "error", issue);
		};

		// Serialize commands and export together: an export requested after Apply
		// must include that commit. A rejected command must not poison later work.
		let queue: Promise<void> = Promise.resolve();
		const command = <A>(work: () => Promise<A>): Promise<A> => {
			if (closed)
				return Promise.reject(new Error("This save session is closed."));
			if (registry) registry.set(pendingAtom, registry.get(pendingAtom) + 1);
			const result = queue.then(work);
			queue = result.then(
				() => {},
				() => {},
			);
			return result.finally(() => {
				if (registry) registry.set(pendingAtom, registry.get(pendingAtom) - 1);
			});
		};
		// Both direct commands and streams can deliver a revision. Projection only
		// builds detached presentation data; Atom/cache changes wait for success.
		type Publication = {
			catalog: ItemMetadata | undefined;
			revision: number;
			nextIdentity: number;
			chestRevision: number;
			view: EditorView | undefined;
			chests: ChestProjection | undefined;
		};
		// History reuses unchanged save branches. Location views depend only on
		// the locations tree, layout ID, and season, so unrelated revisions
		// can reuse the immutable view without rebuilding map state.
		const locationViews = new WeakMap<
			NonNullable<SaveDocument["SaveGame"]["locations"]>,
			{
				layout: string | undefined;
				season: string | undefined;
				catalog: ItemMetadata | undefined;
				view: EditorView["locations"];
			}
		>();
		const projectLocations = (
			document: SaveDocument,
		): EditorView["locations"] => {
			const {
				locations,
				whichFarm: layout,
				currentSeason: season,
			} = document.SaveGame;
			if (locations === undefined) return [];
			const cached = locationViews.get(locations);
			if (
				cached &&
				cached.layout === layout &&
				cached.season === season &&
				cached.catalog === catalog
			)
				return cached.view;
			const view = immutableView(readLocations(document, catalog));
			locationViews.set(locations, { layout, season, catalog, view });
			return view;
		};
		const projectPublication = (state: HistoryState) => {
			const stamp = {
				catalog,
				revision: state.revision,
				nextIdentity: state.nextIdentity,
				chestRevision: state.chestRevision,
				view: undefined,
				chests: undefined,
			} satisfies Publication;
			// A same-revision snapshot only needs a new projection after the lookup changes.
			if (
				closed ||
				!registry ||
				state.revision < (registry.get(viewAtom)?.revision ?? -1) ||
				(state.revision === registry.get(viewAtom)?.revision &&
					registry.get(itemMetadataAtom) === catalog)
			)
				return stamp;
			// Keep the whole generation when the chest token and lookup are unchanged.
			// Otherwise recheck individual chest dependencies. Do not install the
			// candidate here: an outer transaction may still retry projection.
			const chests =
				chestCache?.revision === state.chestRevision &&
				chestCache.projection.catalog === catalog
					? chestCache.projection
					: projectChests(state, chestCache?.projection, catalog);
			return {
				...stamp,
				chests,
				view: immutableView(
					project(
						state,
						options.includeProofs ?? false,
						chests.views,
						projectLocations(state.document),
						catalog,
					),
				),
			};
		};
		const publish = (publication: Publication) => {
			const next = publication.view;
			const chests = publication.chests;
			// A later command or stream may already have displayed a newer revision.
			// Keep the captured receipt for its caller, while rejecting display regressions.
			// A delayed stream emission may carry an older lookup for the same save.
			if (
				!closed &&
				registry &&
				next &&
				chests &&
				publication.catalog === catalog &&
				(next.revision > (registry.get(viewAtom)?.revision ?? -1) ||
					(next.revision === registry.get(viewAtom)?.revision &&
						registry.get(itemMetadataAtom) !== catalog))
			) {
				// Replace the current generation only after publication wins. Its source
				// keys are weak, and its values retain presentation data only.
				chestCache = {
					revision: publication.chestRevision,
					projection: chests,
				};
				registry.set(viewAtom, next);
				registry.set(itemMetadataAtom, publication.catalog);
				// Selection belongs to the file, not a page index. Preserve its
				// stable ID through revisions; only unavailable/ambiguous owners
				// fall back to the first currently supported farmer.
				const choices = next.farmerChoices.filter(
					(character) => character.supported,
				);
				if (
					!choices.some(
						(character) =>
							character.farmerId === registry?.get(selectedFarmerAtom),
					)
				)
					registry.set(selectedFarmerAtom, choices[0]?.farmerId);
			}
		};
		// Browser imports already checked the original in the worker. Direct model
		// fixtures retain the same check without requiring a processing transport.
		const loadValidation =
			importValidation ?? inspectSave((yield* session.snapshot).document);
		// Seed cache keys from owned committed branches, rather than from a
		// detached import/validation document with unrelated object identities.
		publish(yield* session.forProjection(projectPublication).snapshot);
		// Own the observer fiber with the file, not with an individual screen. Panel
		// navigation should neither fork additional streams nor lose committed state.
		const stream = Stream.unwrap(
			Effect.gen(function* () {
				yield* Effect.acquireRelease(
					Effect.sync(() => {
						resources.streams++;
					}),
					() =>
						Effect.sync(() => {
							resources.streams--;
						}),
				);
				// The command result may already have projected this revision. Skip
				// that duplicate before projecting. Lower-level writes and other models
				// still arrive here; ordinary engine streams remain detached snapshots.
				return session
					.forProjection(projectPublication)
					.changesAfter(() => registry?.get(viewAtom)?.revision);
			}),
		);
		yield* Effect.forkScoped(
			Stream.runForEach(stream, (state) =>
				Effect.sync(() => publish(state)),
			).pipe(
				Effect.catchCause((cause) =>
					Effect.sync(() => reportCause(cause, "view")),
				),
			),
		);
		const view: Readable<EditorView | undefined> = {
			subscribe: (notify) => {
				if (!registry) {
					notify(undefined);
					return () => {};
				}
				return registry.subscribe(viewAtom, notify, { immediate: true });
			},
		};
		const live = () => {
			if (closed || !engine) throw new Error("This save session is closed.");
			return engine;
		};
		// Build a small facade on demand so retained closed model handles do not
		// keep another session reference beyond the clearable engine variable.
		const publication = () => live().forProjection(projectPublication);
		const run = <A, E>(effect: Effect.Effect<A, E>) =>
			runWithContext(
				Effect.gen(function* () {
					const fiber = yield* Effect.forkScoped(effect);
					return yield* Fiber.join(fiber);
				}).pipe(Effect.provideService(Scope.Scope, scope)),
			);
		let metadataReady: Promise<void> | undefined;
		const loadItemMetadata = () => {
			if (registry?.get(itemMetadataAtom) !== undefined)
				return Promise.resolve();
			// Wait outside the command queue so an outstanding request never
			// delays Calendar edits. Refresh the latest revision inside the queue.
			return (metadataReady ??= itemMetadataResource.promise
				.then((resolved) =>
					command(async () => {
						const previous = catalog;
						catalog = resolved;
						try {
							publish(await run(publication().snapshot));
						} catch (error) {
							catalog = previous;
							throw error;
						}
					}),
				)
				.catch((error: unknown) => {
					// A future region can retry without recreating the save session.
					metadataReady = undefined;
					throw error;
				}));
		};
		// The diagnostic tabs share one projection per published revision.
		// Wait for the resource outside the file queue so unrelated edits can run.
		const loadProgress = (revision: number) => {
			if (closed || !acceptingCommands)
				return Promise.reject(new Error("This save session is closed."));
			// While the resource or queue is pending, newer views can join the
			// same read. The snapshot taken inside the queue assigns its revision.
			if (
				progressRequest &&
				(progressRequest.revision === undefined ||
					progressRequest.revision === revision)
			)
				return progressRequest.promise;
			const promise: Promise<ImmutableView<ProgressView>> = Promise.all([
				progressDiagnosticsResource.promise,
				import("../progress/progress-data.ts"),
			]).then(([diagnostics, { readProgress }]) =>
				command(() =>
					run(
						Effect.map(
							live().snapshot,
							({ document, revision: snapshotRevision }) => {
								const projection = immutableView(
									readProgress(document, diagnostics),
								);
								// Cache the revision actually read so an edit made during
								// loading does not cause a second history copy.
								if (progressRequest?.promise === promise)
									progressRequest.revision = snapshotRevision;
								return projection;
							},
						),
					),
				),
			);
			progressRequest = { revision: undefined, promise };
			// Old rejections must leave a newer revision’s request in place.
			void promise.catch(() => {
				if (progressRequest?.promise === promise) progressRequest = undefined;
			});
			return promise;
		};
		const execute = async (
			actions: readonly MutationRequest[],
			expectedRevision?: number,
		) => {
			await command(async () => {
				const result = await run(
					publication().execute(actions, undefined, expectedRevision),
				);
				publish(result);
			});
		};
		// Domain programs carry their inferred errors and ambient metadata into the
		// same command queue. This boundary does not enumerate feature actions or
		// erase their tagged failures into a framework-wide error union.
		const transact = <E>(
			program: Effect.Effect<
				unknown,
				E,
				TransactionDraft | ReviewJournal | InventoryEdits
			>,
			expectedRevision?: number,
		) =>
			command(async () => {
				publish(await run(publication().transact(program, expectedRevision)));
			});
		// Execute inside the file scope and queue, preserving the full Exit until
		// the boundary distinguishes expected failures, cancellation and defects.
		const submit = <A, E>(
			work: () => Effect.Effect<A, E>,
			{ preserveEdit = false, dialogOwnsFailure = false } = {},
		): Promise<CommandResult<A, E | MutationError>> => {
			if (closed || !acceptingCommands) return Promise.resolve(null);
			return command(async () => {
				if (closed) return null;
				const exit = await runExitWithContext(
					Effect.gen(function* () {
						const fiber = yield* Effect.forkScoped(
							Effect.gen(function* () {
								// A different command is a gesture boundary even when
								// its domain operation is subsequently rejected.
								if (!preserveEdit) yield* live().endEdit();
								return yield* Effect.suspend(work);
							}),
						);
						return yield* Fiber.join(fiber);
					}).pipe(Effect.provideService(Scope.Scope, scope)),
				);
				if (Exit.isSuccess(exit)) return Result.succeed(exit.value);
				// A mixed failure/defect must not be reduced to its first typed error.
				if (!Cause.hasDies(exit.cause) && !Cause.hasInterrupts(exit.cause)) {
					const failure = Cause.findError(exit.cause);
					if (Result.isSuccess(failure)) return Result.fail(failure.success);
				}
				reportCause(exit.cause, dialogOwnsFailure ? undefined : "command");
				return null;
			});
		};
		const publishEffect = <E>(effect: Effect.Effect<Publication, E>) =>
			Effect.flatMap(effect, (state) =>
				Effect.sync(() => {
					publish(state);
				}),
			);
		const edits = {
			// Symbols survive reactive descriptor wrapping without proxy identity drift.
			scope: Symbol("editor-fields"),
			endActive: () => submit(() => live().endEdit(), { preserveEdit: true }),
			begin: (fieldKey: string): EditGesture => {
				const gesture = Object.freeze({ fieldKey });
				gestures.set(gesture, `edit:${++nextGesture}:${fieldKey}`);
				return gesture;
			},
			end: (gesture: EditGesture) =>
				submit(
					() => {
						const key = gestures.get(gesture);
						return key === undefined
							? Effect.fail(
									new SessionRejected(
										"other-session",
										"This edit belongs to another save session.",
									),
								)
							: live().endEdit(key);
					},
					{ preserveEdit: true },
				),
		};
		// Read the history entry inside the command queue, after preceding edits
		// have published. A queued shortcut may run against a newer history cursor.
		const stepHistory = (direction: "undo" | "redo") =>
			submit(() => {
				const before = registry?.get(viewAtom);
				const entry =
					direction === "undo"
						? before?.entries.findLast((row) => row.applied)
						: before?.entries.find((row) => !row.applied);
				return Effect.map(publishEffect(publication()[direction]), () => {
					// Only the reverted entry's confirmations become stale. Other
					// applied edits and repeated history notices still stack.
					if (entry && direction === "undo" && registry)
						registry.set(
							noticeAtom,
							registry
								.get(noticeAtom)
								.filter((notice) => notice.historyId !== entry.id),
						);
					// Return the exact queued edit so the UI can format its historical
					// values even if a subsequent command has moved the cursor.
					return entry;
				});
			});
		const commands = {
			/** Build a detached immutable export comparison only for review consumers.
			 * The file queue orders it after pending writes; viewing never creates an
			 * Undo entry or closes a still-active field gesture on its own. */
			review: () =>
				submit(
					() =>
						Effect.map(live().snapshot, (state) =>
							immutableView(projectReview(state, catalog)),
						),
					{ preserveEdit: true },
				),
			edit: <E>(
				program: Effect.Effect<
					unknown,
					E,
					TransactionDraft | ReviewJournal | InventoryEdits
				>,
				gesture: EditGesture,
			) =>
				submit(
					() => {
						const key = gestures.get(gesture);
						if (key === undefined)
							return Effect.fail(
								new SessionRejected(
									"other-session",
									"This edit belongs to another save session.",
								),
							);
						return Effect.asVoid(
							publishEffect(publication().transact(program, undefined, key)),
						);
					},
					{ preserveEdit: true },
				),
			selectFarmer: (farmerId: string) =>
				submit(() =>
					Effect.gen(function* () {
						const state = yield* live().snapshot;
						if (
							!readFarmerChoices(state.document).some(
								(character) =>
									character.supported && character.farmerId === farmerId,
							)
						)
							return yield* new SessionRejected(
								"farmer",
								"Choose a farmer with an unambiguous saved identifier.",
							);
						if (registry) registry.set(selectedFarmerAtom, farmerId);
					}),
				),
			/** Move or swap farmer slots or virtual chest targets, returning the moved instance. */
			moveInventoryItem: (request: InventoryMoveRequest) =>
				submit(() =>
					Effect.gen(function* (): Effect.fn.Return<
						InventoryMoveReceipt,
						MutationError
					> {
						// Read and execute while this command owns the UI queue. The history
						// resolver rechecks both handles against the authoritative revision.
						const before = yield* publication().snapshot;
						const after = yield* publication().execute(
							[request],
							undefined,
							before.revision,
						);
						publish(after);
						// Handles travel with whole records, so the committed owner is known
						// without a later snapshot that could already reflect queued Undo.
						return {
							ownerId: request.toOwnerId,
							entityId: request.entityId,
						} satisfies InventoryMoveReceipt;
					}),
				),
			/** Publish a slot replacement and return its exact committed identity pair. */
			changeInventorySlot: (request: InventorySlotRequest) =>
				submit(() =>
					Effect.gen(function* (): Effect.fn.Return<
						InventoryReplacementReceipt,
						MutationError
					> {
						// Resolve the destination before executing within this command queue.
						// Expected revision also protects callers that hold the lower engine API.
						const before = yield* publication().snapshot;
						const after = yield* publication().execute(
							[request],
							undefined,
							before.revision,
						);
						// One lifecycle request allocates exactly one replacement at the
						// chosen slot, even if the saved chest omits its empty tail.
						const entityId =
							after.nextIdentity === before.nextIdentity + 1
								? `item:${after.nextIdentity}`
								: undefined;
						// A successful add/remove always allocates a replacement handle. Read
						// it from that committed state, never from a later snapshot after Undo.
						if (!(entityId != null && entityId !== ""))
							return yield* Effect.die(
								new Error("Committed backpack replacement has no identity"),
							);
						publish(after);
						return {
							ownerId: request.ownerId,
							previousEntityId: request.entityId,
							entityId,
						} satisfies InventoryReplacementReceipt;
					}),
				),
			transact: <A, E>(
				program: Effect.Effect<
					A,
					E,
					TransactionDraft | ReviewJournal | InventoryEdits
				>,
				expectedRevision?: number,
			) =>
				submit(() =>
					Effect.gen(function* () {
						// History owns the commit; this delivery describes its exact revision.
						// Capture the domain receipt per queued submission and expose it only
						// after that transaction succeeds. Failed/retried attempts never emit it.
						const receipt: { current: Option.Option<A> } = {
							current: Option.none(),
						};
						const state = yield* publication().transact(
							program.pipe(
								Effect.tap((value) =>
									Effect.sync(() => {
										receipt.current = Option.some(value);
									}),
								),
							),
							expectedRevision,
						);
						publish(state);
						if (Option.isNone(receipt.current))
							return yield* Effect.die(
								new Error("A committed transaction has no domain receipt"),
							);
						return receipt.current.value;
					}),
				),
			execute: (
				actions: readonly MutationRequest[],
				expectedRevision?: number,
			) =>
				submit(() =>
					publishEffect(
						publication().execute(actions, undefined, expectedRevision),
					),
				),
			undo: () => stepHistory("undo"),
			redo: () => stepHistory("redo"),
			export: () =>
				submit(
					() =>
						Effect.gen(function* () {
							const state = yield* live().snapshot;
							// The queue fixes the export revision before transport detaches it.
							// Browser exports encode and validate in the file-owned worker.
							return yield* processor.export(
								state.document,
								options.validateExport !== false,
							);
						}),
					// The modal reports preparation failure, so do not enqueue a duplicate toast.
					{ dialogOwnsFailure: true },
				),
		};
		// Each field snapshot captures its source revision. A dirty draft keeps that
		// handle, so undo/redo or any intervening commit causes an explicit conflict.
		const dateField: Field<GameDate> = {
			label: "Farm date",
			description: "Apply the date as one undoable action.",
			parse: parseDateDraft,
			format: formatDateDraft,
			value: derived(view, (state) => ({
				key: "calendar-date",
				value: state
					? state.calendar.date
					: { year: 1, season: SEASONS[0], day: 1 },
				revision: state?.revision ?? -1,
				available: state !== undefined,
				commit: async (value: GameDate) => {
					const result = await commands.transact(
						setCalendarDate(value),
						state?.revision,
					);
					return result;
				},
			})),
		};

		return {
			// Exit stops new UI commands immediately. The scope still owns the
			// registry until the workspace has unmounted and releases it.
			stopAcceptingCommands: () => {
				acceptingCommands = false;
			},
			// The UI provider borrows this registry; the Effect file scope remains
			// its sole owner. Expose read-only atom types so bindings cannot bypass
			// explicit commands by assigning a new feature projection.
			atomBindings: {
				registry: registry,
				view: viewAtom,
				itemMetadata: itemMetadataAtom,
				selectedFarmerId: selectedFarmerAtom,
				pending: pendingAtom,
				notice: noticeAtom,
			},
			loadItemMetadata,
			loadProgress,
			loadValidation,
			commands,
			edits,
			selectedFarmerId: {
				subscribe: (notify: (value: string | undefined) => void) => {
					if (!registry) {
						notify(undefined);
						return () => {};
					}
					return registry.subscribe(selectedFarmerAtom, notify, {
						immediate: true,
					});
				},
			} satisfies Readable<string | undefined>,
			showNotice,
			dismissNotice: (id: number) => {
				if (!registry) return;
				// A delayed timeout can only dismiss the card that started it.
				registry.set(
					noticeAtom,
					registry.get(noticeAtom).filter((notice) => notice.id !== id),
				);
			},
			// Promise/rejection adapters remain for the original comparator tests.
			// Rendered editing flows use commands and never inspect defect causes.
			view,
			dateField,
			execute,
			transact,
			pending: {
				subscribe: (notify: (value: number) => void) => {
					if (!registry) {
						notify(0);
						return () => {};
					}
					return registry.subscribe(pendingAtom, notify, { immediate: true });
				},
			} satisfies Readable<number>,
			undo: () =>
				command(async () => {
					publish(await run(publication().undo));
				}),
			redo: () =>
				command(async () => {
					publish(await run(publication().redo));
				}),
			// Encode only the preservation document; session provenance and history
			// remain internal. Decode once to reject an unreadable output before download.
			export: () =>
				command(async () => {
					await run(live().endEdit());
					const state = await run(live().snapshot);
					return await run(processor.export(state.document, false));
				}),
			snapshot: () => command(() => run(live().snapshot)),
		};
	});
export type EditorModel = Effect.Success<ReturnType<typeof makeEditorModel>>;

export interface OpenEditorOptions {
	includeProofs?: boolean | undefined;
	validateExport?: boolean | undefined;
	signal?: AbortSignal | undefined;
}

// Scope acquisition can fail after some resources exist. Close on every failure
// path as well as normal teardown; callers receive ownership only after success.
/**
 * Decode an import and acquire its calendar session, read models and registry.
 * The caller owns `close()`: unmount registry consumers before awaiting it.
 * Failed acquisition releases resources before rejecting.
 * The caller must select a processing layer; there is no implicit execution mode.
 *
 * The production projections and export validation are enabled by default;
 * `includeProofs` and `validateExport: false` support the comparison lab.
 * @returns The application model and the function that closes its file scope.
 */
// Keep byte-based tools and test contracts stable while the UI opts into file
// streaming explicitly. Both entry points acquire the same file-owned scope.
export const openEditor = (
	processingLayer: Layer.Layer<SaveProcessor>,
	bytes: Uint8Array,
	limits: HistoryLimits = {},
	options: OpenEditorOptions = {},
) => openEditorInput(processingLayer, bytes, limits, options);
export const openEditorBlob = (
	processingLayer: Layer.Layer<SaveProcessor>,
	blob: Blob,
	limits: HistoryLimits = {},
	options: OpenEditorOptions = {},
) => openEditorInput(processingLayer, blob, limits, options);

async function openEditorInput(
	processingLayer: Layer.Layer<SaveProcessor>,
	input: Uint8Array | Blob,
	limits: HistoryLimits = {},
	options: OpenEditorOptions = {},
) {
	const scope = Scope.makeUnsafe();
	try {
		// Choose implementations at the composition boundary. Build them into the
		// file's explicit scope so returning the model does not close its worker.
		const services = await Effect.runPromise(
			Layer.buildWithScope(processingLayer, scope),
			{
				signal: options.signal,
			},
		);
		const model = await Effect.runPromise(
			Effect.gen(function* () {
				const processor = yield* SaveProcessor;
				// The worker exists before decode so Cancel can interrupt import and
				// close its scope even before there is an installed editor session.
				// Real file imports keep their Blob until the worker opens its stream.
				// Byte callers and minimal injected processors retain the established path.
				const imported = yield* input instanceof Uint8Array
					? processor.import(input)
					: processor.importBlob
						? processor.importBlob(input)
						: Effect.promise(() => input.arrayBuffer()).pipe(
								Effect.flatMap((bytes) =>
									processor.import(new Uint8Array(bytes)),
								),
							);
				const session = yield* makeHistorySession(imported.document, limits);
				return yield* makeEditorModel(
					session,
					processor,
					options,
					imported.validation,
				);
			}).pipe(
				Effect.provideContext(services),
				Effect.provideService(Scope.Scope, scope),
			),
			{ signal: options.signal },
		);
		return {
			model,
			close: () =>
				Effect.runPromise(Scope.close(scope, Exit.succeed(undefined))),
		};
	} catch (error) {
		await Effect.runPromise(Scope.close(scope, Exit.succeed(undefined)));
		throw error;
	}
}

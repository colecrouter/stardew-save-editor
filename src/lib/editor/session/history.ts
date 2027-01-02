import {
	Effect,
	JsonPatch,
	Option,
	Result,
	Stream,
	TxSubscriptionRef,
} from "effect";

import type { EquipmentIdentities } from "../inventory/equipment.ts";
import { inventoryContainers } from "../inventory/inventory-containers.ts";
import { resolveInventorySlotChange } from "../inventory/inventory-lifecycle.ts";
import { resolveInventoryMove } from "../inventory/inventory-movement.ts";
import {
	backpackFarmers,
	hasBackpackFarmerId,
	InventoryEdits,
	makeInventoryEdits,
	sameChestProjectionInputs,
} from "../inventory/inventory-operations.ts";
import { isInventoryMutation } from "../inventory/inventory-transition.ts";
import {
	type DomainState,
	MutationError,
	type MutationRequest,
	type ResolvedMutation,
	type SaveDocument,
	type SessionState,
} from "./domain.ts";
import { SessionRejected } from "./mutation-error.ts";
import { coreOperations, EditorOperations } from "./operations.ts";
import { nonemptyText } from "./plain-data.ts";
import { isSavedData, patchValue, savedBytes } from "./saved-data.ts";
import {
	collectTransactionMetadata,
	headingOperations,
	type ReviewJournal,
	type ReviewMetadata,
} from "./transaction-annotations.ts";
import {
	makeTransactionDraftFromCommitted,
	TransactionDraft,
} from "./transaction-draft.ts";

interface Entry {
	equipmentBefore: EquipmentIdentities;
	equipmentAfter: EquipmentIdentities;
	bytes: number;
	domainBefore: DomainState;
	domainAfter: DomainState;
	identitiesBefore: Record<string, string[]>;
	identitiesAfter: Record<string, string[]>;
	id: number;
	// Domain inputs remain typed at their call sites. History needs presentation
	// and an opaque operation identifier, not a union of every executable command.
	intent: {
		intent: { type: string };
		label: string;
		review: "standalone" | "compact";
	};
	annotations: readonly ReviewMetadata[];
	actions: readonly ResolvedMutation[];
	forward: JsonPatch.JsonPatch;
	backward: JsonPatch.JsonPatch;
}
// Optional session metadata can be explicitly unavailable or reset; generated
// saved records retain their separate absent-field contract.
interface History {
	// The baseline is retained only while one field gesture is open. Each write is
	// still atomic; this state describes Undo grouping, never an open transaction.
	editGroup?: { key: string; before: Omit<History, "editGroup"> } | undefined;

	equipmentIdentities: EquipmentIdentities;
	domainState: DomainState;
	retainedBytes: number;
	nextIdentity: number;
	identities: Record<string, string[]>;
	revision: number;
	// Domain-input version survives snapshot detachment and skipped deliveries.
	chestRevision: number;
	document: SaveDocument;
	baseline: SaveDocument;
	// Import-time instance handles travel with the retained baseline, independently
	// of evictable Undo entries. Net review can then identify original inventory
	// instances after moves, removals and long editing sessions.
	baselineIdentities: Record<string, string[]>;
	baselineEquipmentIdentities: EquipmentIdentities;
	// Computed while immutable branches are still shared, before public detachment.
	net: JsonPatch.JsonPatch;
	entries: Entry[];
	cursor: number;
	nextId: number;
	dropped: number;
}

// Saved values are cloneable records, arrays and scalar values, including exact
// 64-bit integers. Validation excludes class instances and cyclic graphs;
// structuredClone establishes ownership at the session and draft boundaries.
// Effect's patch implementation compares leaves directly and does not stringify.
const json = patchValue;
// These patches are generated from validated SaveDocuments (or their exact
// inverses), not external patch requests. Keep the JSON/SaveDocument assertion
// at this one representation boundary; Effect's patch API forgets the root type.
const applyDocumentPatch = (
	patch: JsonPatch.JsonPatch,
	document: SaveDocument,
): SaveDocument => {
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- The patch is derived from SaveDocument roots and preserves their envelope; the library forgets the root type.
	return JsonPatch.apply(patch, json(document)) as unknown as SaveDocument;
};
const isDomainState = (value: unknown): value is DomainState =>
	value !== null &&
	typeof value === "object" &&
	!Array.isArray(value) &&
	isSavedData(value);

/** Bounds retained undo entries and serialized payload bytes, not total heap use. */
export interface HistoryLimits {
	entries?: number | undefined;
	bytes?: number | undefined;
}

// Bound serialized entry payloads (including identities and intent), not JS heap
// overhead or the baseline/current document. Count the size field itself too.
function entryBytes(payload: Omit<Entry, "bytes">): number {
	const base = savedBytes(payload);
	const prefix = ',"bytes":'.length;
	let size = base + prefix + 1;
	while (size !== base + prefix + String(size).length)
		size = base + prefix + String(size).length;
	return size;
}

/**
 * Acquire authoritative document/history state in the enclosing Effect scope.
 * Prepared document, identity, domain-state and review changes commit atomically;
 * failed preparation publishes none of them. External side effects are not undone.
 *
 * Limits default to 100 entries and 8 MiB; the import baseline survives eviction.
 * Item handles are allocated only for supported, unambiguous backpack arrays;
 * unsupported inventories remain preserved and do not block other save edits.
 */
// Callers provide decoded SaveDocuments: import owns schema validation and local
// constructors/commands must uphold that contract. The plain-data check below
// establishes clone/patch safety, not a second interpretation of CLR field types.
export const makeHistorySession = (
	document: SaveDocument,
	limits: number | HistoryLimits = {},
	initialDomainState: DomainState = {},
) =>
	Effect.gen(function* () {
		const operations = Option.getOrElse(
			yield* Effect.serviceOption(EditorOperations),
			() => coreOperations,
		);
		const limit = typeof limits === "number" ? limits : (limits.entries ?? 100);
		const byteLimit =
			typeof limits === "number"
				? 8 * 1024 * 1024
				: (limits.bytes ?? 8 * 1024 * 1024);
		if (!Number.isInteger(limit) || limit < 1)
			return yield* new MutationError(
				"History limit must be a positive integer",
			);
		if (!Number.isSafeInteger(byteLimit) || byteLimit < 1)
			return yield* new MutationError(
				"History byte budget must be a positive safe integer",
			);
		if (!isSavedData(document))
			return yield* new MutationError("History requires plain saved data");
		const baseline = structuredClone(document);
		if (!isDomainState(initialDomainState))
			return yield* new MutationError("Domain state requires plain saved data");
		// Item IDs describe types, not instances. Allocate session-only handles,
		// including opaque/empty slots, without adding fields to the exported save.
		let nextIdentity = 0;
		const identities: Record<string, string[]> = {};
		const equipmentIdentities: EquipmentIdentities = {};
		// Imported owner IDs may equal prototype property names. Retain dictionary
		// semantics without assigning the untyped result of Object.create.
		Object.setPrototypeOf(identities, null);
		Object.setPrototypeOf(equipmentIdentities, null);
		// Synchronous slot maps share one allocator so owner boundaries never reset
		// the session's identity sequence.
		const allocateIdentity = () => `item:${++nextIdentity}`;
		// Allocate handles only when ownership and slot order can be resolved safely.
		// Unsupported inventories and duplicate farmer IDs stay in the document,
		// but cannot prevent calendar/Farm edits or gain editable item handles.
		const inventoryFarmers = backpackFarmers(baseline);
		for (const farmer of inventoryFarmers) {
			// Opaque identifiers can contain non-callable conversion properties.
			// Validate their scalar shape before attempting string conversion.
			if (!hasBackpackFarmerId(farmer)) continue;
			const id = String(farmer["UniqueMultiplayerID"]);
			if (
				inventoryFarmers.filter(
					(other) =>
						hasBackpackFarmerId(other) &&
						String(other["UniqueMultiplayerID"]) === id,
				).length !== 1 ||
				farmer["items"] === null ||
				farmer["items"] === undefined ||
				!Array.isArray(farmer["items"])
			)
				continue;
			identities[id] = farmer["items"].map(allocateIdentity);
			// Equipment has stable field locations, including absent fields. Its handles
			// remain session-only; allocating them must not materialize empty XML nodes.
			equipmentIdentities[id] = {
				hat: allocateIdentity(),
				leftRing: allocateIdentity(),
				rightRing: allocateIdentity(),
				boots: allocateIdentity(),
				shirtItem: allocateIdentity(),
				pantsItem: allocateIdentity(),
				trinketItem: allocateIdentity(),
			};
		}
		// Virtual empty chest slots receive handles without materializing them in XML.
		for (const owner of inventoryContainers(baseline)) {
			if (owner.kind === "chest")
				identities[owner.id] = owner.slots.map(allocateIdentity);
		}
		const ref = yield* TxSubscriptionRef.make<History>({
			domainState: structuredClone(initialDomainState),
			retainedBytes: 0,
			nextIdentity,
			identities,
			equipmentIdentities,
			revision: 0,
			chestRevision: 0,
			document: baseline,
			net: [],
			baseline,
			baselineIdentities: identities,
			baselineEquipmentIdentities: equipmentIdentities,
			entries: [],
			cursor: 0,
			nextId: 1,
			dropped: 0,
		});
		let closed = false;
		yield* Effect.addFinalizer(() =>
			Effect.gen(function* () {
				closed = true;
				// A retained gesture handle must not keep its start-document snapshot
				// alive after the file scope closes. Ordinary history is unaffected.
				yield* Effect.tx(
					TxSubscriptionRef.update(ref, (state) => {
						const { editGroup: _group, ...finished } = state;
						return finished;
					}),
				);
			}),
		);

		// Every entry, whether driven by legacy commands or a typed Effect program,
		// uses this one diff/budget/retention path. Annotation success alone cannot
		// create a history entry when document, provenance and identities did not change.
		const finish = (
			state: History,
			input: SessionState,
			nextIdentities: History["identities"],
			updatedIdentity: number,
			resolved: readonly ResolvedMutation[],
			label?: string,
			annotations: readonly ReviewMetadata[] = [],
			nextEquipmentIdentities: EquipmentIdentities = state.equipmentIdentities,
		): Result.Result<History, MutationError> => {
			let prepared = input;
			// Quiet children remain in annotations, but a standalone child should
			// supply the group heading rather than being drowned out by maintenance.
			const annotationLabel = headingOperations(annotations)
				.map((value) => nonemptyText(value.label) ?? "Unlabelled changes")
				.join("; ");
			// Adapters may retain their mutable drafts. Detach every changed value,
			// then replay onto our immutable document: unchanged branches remain
			// session-owned and shared with earlier revisions and the import baseline.
			// No draft object crosses this publication boundary by reference.
			const forward = structuredClone(
				JsonPatch.get(json(state.document), json(prepared.document)),
			);
			prepared = {
				document: applyDocumentPatch(forward, state.document),
				domainState: structuredClone(input.domainState ?? {}),
				history: structuredClone(input.history),
			};
			// Swapping byte-identical items still moves distinct session entities.
			// Keep that undoable even when the XML has no net difference.
			if (
				forward.length === 0 &&
				JsonPatch.get(json(state.domainState), json(prepared.domainState ?? {}))
					.length === 0 &&
				JSON.stringify(nextIdentities) === JSON.stringify(state.identities) &&
				JSON.stringify(nextEquipmentIdentities) ===
					JSON.stringify(state.equipmentIdentities)
			)
				return Result.succeed(state);
			const receipts = prepared.history;
			const first = receipts[0] ?? {
				intent: resolved.find((action) => action.type === "reorder") ??
					resolved[0] ?? { type: "effect-transaction" },
				label: resolved.some((action) => action.type === "reorder")
					? "Reorder backpack"
					: "Unlabelled changes",
				review: "compact" as const,
			};
			const payload: Omit<Entry, "bytes"> = {
				domainBefore: state.domainState,
				domainAfter: prepared.domainState ?? {},
				equipmentBefore: state.equipmentIdentities,
				equipmentAfter: nextEquipmentIdentities,
				identitiesBefore: state.identities,
				identitiesAfter: nextIdentities,
				id: state.nextId,
				actions: structuredClone(resolved),
				// Legacy slot commands publish receipts rather than journal entries.
				// Preserve their original ordering and explicit group titles. Only lift
				// display metadata, never document patches or mutable item records.
				annotations: structuredClone(
					label === undefined &&
						annotations.length === 0 &&
						receipts.some((receipt) => receipt.description !== undefined)
						? receipts.map(({ label: title, description }) =>
								description ? { label: title, description } : { label: title },
							)
						: annotations,
				),
				intent: {
					intent: structuredClone(first.intent),
					label:
						label ??
						(annotations.length > 0 ? annotationLabel : undefined) ??
						(receipts.length > 1
							? receipts
									.map(
										(receipt) =>
											nonemptyText(receipt.label) ?? "Unlabelled changes",
									)
									.join("; ")
							: first.label),
					review: (
						annotations.length > 0
							? annotations.some((value) => value.emphasis !== "compact")
							: (receipts.length === 0 && forward.length > 0) ||
								receipts.some((receipt) => receipt.review === "standalone")
					)
						? "standalone"
						: "compact",
				},
				forward,
				backward: JsonPatch.get(json(prepared.document), json(state.document)),
			};
			const entry: Entry = { ...payload, bytes: entryBytes(payload) };
			// Reject one oversized operation before publishing anything. Silently
			// applying an action that cannot be undone would be misleading.
			if (entry.bytes > byteLimit)
				return Result.fail(
					new SessionRejected(
						"history-limit",
						"This action exceeds the undo history byte budget",
					),
				);
			const entries = [...state.entries.slice(0, state.cursor), entry];
			let retainedBytes = entries.reduce(
				(total, operationEntry) => total + operationEntry.bytes,
				0,
			);
			let evict = 0;
			while (entries.length - evict > limit || retainedBytes > byteLimit) {
				const removed = entries[evict];
				if (!removed)
					throw new Error("History byte accounting exceeded its entries");
				retainedBytes -= removed.bytes;
				evict++;
			}
			return Result.succeed({
				...state,
				retainedBytes,
				domainState: prepared.domainState ?? {},
				identities: nextIdentities,
				equipmentIdentities: nextEquipmentIdentities,
				nextIdentity: updatedIdentity,
				document: prepared.document,
				entries: entries.slice(evict),
				cursor: entries.length - evict,
				nextId: state.nextId + 1,
				dropped: state.dropped + evict,
			});
		};

		const finishEdit = (
			state: History,
			prepared: SessionState,
			annotations: readonly ReviewMetadata[],
			editKey?: string,
			nextIdentities = state.identities,
			updatedIdentity = state.nextIdentity,
		): Result.Result<History, MutationError> => {
			// Compare against the latest commit once, then recover immutable sharing
			// before comparing with the gesture baseline. Otherwise each keystroke
			// walks the entire save again for the forward, inverse and net patches.
			const step = structuredClone(
				JsonPatch.get(json(state.document), json(prepared.document)),
			);
			prepared = {
				...prepared,
				document: applyDocumentPatch(step, state.document),
			};
			// A repeated valid value creates neither a revision nor a history step.
			if (
				step.length === 0 &&
				JsonPatch.get(json(state.domainState), json(prepared.domainState ?? {}))
					.length === 0
			)
				return Result.succeed(state);
			const { editGroup, ...ungrouped } = state;
			const before =
				editKey !== undefined && editGroup?.key === editKey
					? editGroup.before
					: ungrouped;
			const checked = finish(
				before,
				prepared,
				nextIdentities,
				updatedIdentity,
				[],
				undefined,
				annotations,
			);
			if (Result.isFailure(checked)) return checked;
			const next = checked.success;
			// Recompute both patch directions against the first value, not by
			// appending inverse patches. Returning to that value removes the entry
			// and restores the pre-gesture redo tail without rolling back revisions.
			return Result.succeed(
				editKey === undefined
					? next
					: {
							...next,
							revision: state.revision,
							nextId: Math.max(next.nextId, state.nextId),
							editGroup: { key: editKey, before },
						},
			);
		};

		const updateCommitted = <E = never, R = never>(
			change: (state: History) => History | Effect.Effect<History, E, R>,
			expectedRevision?: number,
			editKey?: string,
		) =>
			Effect.andThen(
				// A new field is a boundary even if its first value is rejected or
				// unchanged. Keep this outside the attempt so failure cannot reopen it.
				editKey === undefined
					? endEdit()
					: Effect.flatMap(TxSubscriptionRef.get(ref), (state) =>
							state.editGroup && state.editGroup.key !== editKey
								? endEdit()
								: Effect.void,
						),
				Effect.tx(
					Effect.gen(function* () {
						const current = yield* TxSubscriptionRef.get(ref);
						// The transaction may retry after another lower-level caller has
						// published a gesture since the outer boundary ran. Re-establish
						// that boundary against this attempt's actual state: otherwise a
						// later field write could reuse a baseline preceding this action.
						const { editGroup, ...withoutGroup } = current;
						const state =
							editKey !== undefined && editGroup?.key === editKey
								? current
								: editGroup
									? withoutGroup
									: current;
						if (closed) return yield* new MutationError("Session closed");
						// A stale draft must fail before its preparer can stage any writes.
						if (
							expectedRevision !== undefined &&
							state.revision !== expectedRevision
						)
							return yield* new SessionRejected(
								"stale",
								"The save changed while editing. Reload the current value.",
							);
						const proposed = change(state);
						const next = Effect.isEffect(proposed) ? yield* proposed : proposed;
						const published =
							next === state
								? state
								: {
										...next,
										revision: current.revision + 1,
										// Use actual committed inputs, not labels: compound/custom
										// operations and Undo may change any domain dependency.
										chestRevision: sameChestProjectionInputs(current, next)
											? current.chestRevision
											: current.chestRevision + 1,
										// Preserve review accuracy across eviction and Undo, without
										// repeating a full baseline diff on detached public documents.
										net: JsonPatch.get(
											json(next.baseline),
											json(next.document),
										),
									};
						// Clearing only grouping metadata does not advance the document
						// revision, but still needs publication into the authoritative ref.
						if (published !== current)
							yield* TxSubscriptionRef.set(ref, published);
						// Return this attempt's exact result; a later ref read could already
						// observe another command or Undo. Delivery happens outside this tx.
						return published;
					}),
				),
			);

		// Ending a gesture changes no saved value or revision. Commit it separately
		// so even a later rejected standalone action cannot reopen an older group.
		const endEdit = (key?: string) =>
			Effect.tx(
				Effect.gen(function* () {
					const state = yield* TxSubscriptionRef.get(ref);
					if (closed) return yield* new MutationError("Session closed");
					if (
						state.editGroup &&
						(key === undefined || state.editGroup.key === key)
					) {
						const { editGroup: _group, ...finished } = state;
						yield* TxSubscriptionRef.set(ref, finished);
					}
				}),
			);
		const detached = (state: History) => {
			const { editGroup: _group, ...visible } = state;
			return structuredClone(visible);
		};
		// Define operation preparation once. Public delivery detaches full snapshots;
		// the owner projection channel converts the exact successful result instead.
		const commandsWith = <Delivered>(
			deliver: (state: History) => Delivered,
		) => {
			const update = <E = never, R = never>(
				change: (state: History) => History | Effect.Effect<History, E, R>,
				expectedRevision?: number,
				editKey?: string,
			) =>
				Effect.map(updateCommitted(change, expectedRevision, editKey), deliver);
			// Each subscription owns its revision cursor. A consumer can acknowledge
			// revisions delivered by another path before copying or projecting them.
			const changesAfter = (publishedRevision: () => number | undefined) =>
				Stream.unwrap(
					Effect.sync(() => {
						// Each subscription retains only a revision number. Retaining the last
						// History here would keep a closed gesture's baseline document alive.
						let revision: number | undefined;
						return TxSubscriptionRef.changesStream(ref).pipe(
							Stream.filter((state) => {
								// Group closure changes only private metadata. Filtering unchanged
								// revisions here keeps blur from copying the whole save again.
								if (state.revision === revision) return false;
								revision = state.revision;
								// Commands can also publish their result directly. Consult the
								// consumer cursor before copying a revision it has already displayed.
								const published = publishedRevision();
								return published === undefined || state.revision > published;
							}),
							Stream.map(deliver),
						);
					}),
				);
			return {
				endEdit,
				snapshot: Effect.map(TxSubscriptionRef.get(ref), deliver),
				changes: changesAfter(() => undefined),
				/** Changes newer than this consumer's already-published revision. */
				changesAfter,

				// A group has one undo boundary and one review emphasis. Each constituent
				// intent remains inspectable; a quiet operation never disappears from patches.
				execute: (
					actions: readonly MutationRequest[],
					label?: string,
					expectedRevision?: number,
				) =>
					update(
						(state) =>
							Effect.gen(function* () {
								if (actions.length === 0) return state;
								// A replaceable adapter may stage in-place writes. Never give it
								// references to published state, including before a later failure.
								let prepared: SessionState = {
									document: structuredClone(state.document),
									domainState: structuredClone(state.domainState),
									history: [],
									inventory: structuredClone({
										identities: state.identities,
										equipmentIdentities: state.equipmentIdentities,
										nextIdentity: state.nextIdentity,
									}),
								};
								let nextIdentities = state.identities;
								let nextEquipmentIdentities = state.equipmentIdentities;
								let updatedIdentity = state.nextIdentity;
								const resolved: ResolvedMutation[] = [];
								for (const requested of structuredClone(actions)) {
									let action: ResolvedMutation;
									// Backpack actions resolve their instances inside this queue turn.
									// A stale view cannot target a replacement by its old slot index.
									if (
										requested.type === "backpack-add" ||
										requested.type === "backpack-remove"
									) {
										action = yield* resolveInventorySlotChange(
											prepared.document,
											nextIdentities,
											requested,
										);
									} else if (requested.type === "backpack-move") {
										// Validate source and destination handles together before preparing
										// an atomic record/identity swap in this same queue turn.
										action = yield* resolveInventoryMove(
											prepared.document,
											nextIdentities,
											requested,
											nextEquipmentIdentities,
										);
									} else {
										action = requested;
									}

									if (
										(requested.type === "item-stack" ||
											requested.type === "item-remove" ||
											requested.type === "item-move") &&
										requested.entityId !== undefined
									) {
										const slot =
											nextIdentities[requested.ownerId]?.indexOf(
												requested.entityId,
											) ?? -1;
										if (slot < 0)
											return yield* new SessionRejected(
												"item-moved",
												"Item no longer belongs to this inventory",
											);
										action = { ...requested, slot };
									}
									// Operations prepare records and session lifetimes together. History
									// validates publication data but never replays slot semantics.
									const previousDomain = prepared.domainState ?? {};
									const previousInventory = prepared.inventory;

									const result = yield* operations.prepare(prepared, action);
									if (
										!result.inventory &&
										previousInventory &&
										isInventoryMutation(action)
									)
										return yield* new MutationError(
											"Inventory adapters must prepare record and identity changes together",
										);
									prepared = {
										...result,
										domainState: result.domainState ?? previousDomain,
										inventory: result.inventory ?? previousInventory,
									};
									if (
										!isSavedData(prepared.document) ||
										!isDomainState(prepared.domainState)
									)
										return yield* new MutationError(
											"Prepared document and domain state require plain JSON data",
										);
									if (prepared.inventory) {
										nextIdentities = prepared.inventory.identities;
										nextEquipmentIdentities =
											prepared.inventory.equipmentIdentities;
										updatedIdentity = prepared.inventory.nextIdentity;
									}
									resolved.push(action);
								}
								return yield* Effect.fromResult(
									finish(
										state,
										prepared,
										nextIdentities,
										updatedIdentity,
										resolved,
										label,
										[],
										nextEquipmentIdentities,
									),
								);
							}),

						expectedRevision,
					),
				// Program error types are inferred locally, not enumerated centrally.
				// Allocate both draft and journal inside the transaction attempt so a
				// retry, interruption or failed child publishes no partial metadata.
				transact: <A, E, R>(
					program: Effect.Effect<
						A,
						E,
						R | TransactionDraft | ReviewJournal | InventoryEdits
					>,
					expectedRevision?: number,
					editKey?: string,
				) =>
					update(
						(state) =>
							Effect.gen(function* () {
								const draft = makeTransactionDraftFromCommitted({
									document: state.document,
									domainState: state.domainState,
									history: [],
								});
								const itemEdits = makeInventoryEdits(
									draft,
									state.identities,
									state.document,
									state.equipmentIdentities,
									state.nextIdentity,
								);
								const { collected, prepared, authorized, inventory } =
									yield* collectTransactionMetadata(program).pipe(
										Effect.provideService(TransactionDraft, draft.service),
										Effect.provideService(InventoryEdits, itemEdits.service),
										// Take the result before close clears retained service state.
										// Escaped capability handles must not retain an abandoned save.
										Effect.flatMap((collectedChanges) =>
											Effect.map(draft.prepared, (preparedCommand) => ({
												collected: collectedChanges,
												inventory: itemEdits.inventory(),
												prepared: preparedCommand,
												// Validate while the attempt still owns its patch/read authority;
												// close then clears those retained values before publication.
												authorized: itemEdits.validate(
													preparedCommand.document,
													state.document,
												),
											})),
										),
										Effect.ensuring(draft.close),
										Effect.ensuring(itemEdits.close),
									);
								// A prepared snapshot must match the exact approved inventory patches
								// and context reads captured before the attempt was closed.
								if (!authorized)
									return yield* new MutationError(
										"Inventory changes or game context did not match the supported item operation",
									);
								// Inventory capabilities return the same paired transition contract as
								// actions. History owns publication, never slot allocation/replay.

								return yield* Effect.fromResult(
									finishEdit(
										state,
										prepared,
										collected.records,
										editKey,
										inventory.identities,
										inventory.nextIdentity,
									),
								);
							}),
						expectedRevision,
						editKey,
					),
				undo: update((state) => {
					if (state.cursor === 0) return state;
					const entry = state.entries[state.cursor - 1];
					if (!entry) throw new Error("Undo cursor has no history entry");
					return {
						...state,
						identities: entry.identitiesBefore,
						equipmentIdentities: entry.equipmentBefore,
						domainState: entry.domainBefore,
						document: applyDocumentPatch(entry.backward, state.document),
						cursor: state.cursor - 1,
					};
				}),
				redo: update((state) => {
					if (state.cursor === state.entries.length) return state;
					const entry = state.entries[state.cursor];
					if (!entry) throw new Error("Redo cursor has no history entry");
					return {
						...state,
						identities: entry.identitiesAfter,
						equipmentIdentities: entry.equipmentAfter,
						domainState: entry.domainAfter,
						document: applyDocumentPatch(entry.forward, state.document),
						cursor: state.cursor + 1,
					};
				}),
				review: Effect.map(TxSubscriptionRef.get(ref), (state) =>
					structuredClone({
						// Original import survives history eviction, so export review remains complete.
						net: state.net,
						entries: state.entries.slice(0, state.cursor),
						dropped: state.dropped,
					}),
				),
			};
		};
		return {
			...commandsWith(detached),
			/** Owner-only result projection for the model bridge. The synchronous
			 * projector must neither mutate nor strongly retain the borrowed source.
			 * Output may contain detached views, scalar receipts and owner-private
			 * projection caches with weak source keys; borrowed data must not escape
			 * through component-facing values.
			 * Keep it pure: an enclosing Effect.tx may retry projection too. Publish
			 * UI effects only after the complete command succeeds. */
			forProjection: <A>(project: (state: HistoryState) => A) =>
				commandsWith((state) => {
					// Gesture baselines are private retention state, never projection input.
					const { editGroup: _group, ...visible } = state;
					return project(visible);
				}),
		};
	});

// Application and comparison views share these session contracts.
export type HistorySession = Effect.Success<
	ReturnType<typeof makeHistorySession>
>;
export type HistoryState = Omit<History, "editGroup">;

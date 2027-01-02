import { untrack } from "svelte";
import { get } from "svelte/store";

import { type Field, type FieldValue, submitDraftValue } from "./field.ts";

/**
 * Create a component-owned editing draft; typing does not mutate the save.
 * Call during Svelte initialization so its source subscription is disposed with
 * the component. The getter may select another field: dirty input is preserved
 * as a conflict until explicitly reloaded, rather than retargeted on submission.
 */
export function createRuneDraft<T>(getField: () => Field<T>) {
	// Editing or reloading clears the previous rejection. A stale submit
	// is a local conflict, independent of any domain validation failure.
	const cleared: { error: string; failure: unknown; stale: boolean } = {
		error: "",
		failure: undefined,
		stale: false,
	};
	const clean = (field: Field<T>, source: FieldValue<T>) => ({
		field,
		base: source,
		current: source,
		text: field.format(source.value),
		dirty: false,
		conflict: false,
		pending: false,
		...cleared,
	});
	const initial = getField();
	let state = $state.raw(clean(initial, get(initial.value)));
	// Component ownership releases the old source on replacement and on teardown.
	// Dirty input keeps its original commit target; replacing a field is a conflict
	// even when the new field happens to have the same key and revision.
	$effect(() => {
		const field = getField();
		return field.value.subscribe((source) =>
			untrack(() => {
				if (!state.dirty && !state.pending) state = clean(field, source);
				else
					state = {
						...state,
						current: source,
						conflict:
							field !== state.field ||
							source.key !== state.base.key ||
							source.revision !== state.base.revision,
					};
			}),
		);
	});
	return {
		get current() {
			return state;
		},
		input(text: string) {
			if (state.pending) return;
			state = {
				...state,
				text,
				dirty: text !== state.field.format(state.base.value),
				...cleared,
			};
		},
		reload() {
			if (!state.pending) {
				const field = getField();
				state = clean(field, get(field.value));
			}
		},
		async submit() {
			const draft = state;
			if (draft.pending || !draft.dirty || !draft.base.available) return;
			if (draft.conflict || getField() !== draft.field) {
				state = {
					...state,
					conflict: true,
					stale: true,
					failure: undefined,
					error: "The save or selection changed. Reload the current value.",
				};
				return;
			}
			state = { ...state, pending: true, ...cleared };
			const result = await submitDraftValue(
				draft.field,
				draft.base,
				draft.text,
				() => {
					// A replacement during the await must not silently discard the old draft.
					if (getField() !== draft.field)
						state = { ...state, pending: false, conflict: true };
					else state = clean(draft.field, get(draft.field.value));
				},
			);
			if (!result.committed) {
				state = {
					...state,
					pending: false,
					failure: result.failure,
					error: result.error,
				};
				return;
			}
			// Only a committed draft should announce success.
			return true;
		},
	};
}

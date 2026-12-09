import { Effect, Result } from "effect";
import { describe, expect, it, vi } from "vitest";
import { render } from "vitest-browser-svelte";
import { userEvent } from "vitest/browser";

import CheckboxField from "../../src/lib/editor/fields/CheckboxField.svelte";
import type { ImmediateField } from "../../src/lib/editor/fields/immediate-field";
import NumberField from "../../src/lib/editor/fields/NumberField.svelte";
import SelectField from "../../src/lib/editor/fields/SelectField.svelte";
import TextField from "../../src/lib/editor/fields/TextField.svelte";
import { MutationError } from "../../src/lib/editor/session/domain";
import { requireInstance } from "../helpers/assertions.ts";

function field<T extends string | number | boolean>(
	value: T,
): ImmediateField<T> {
	return {
		scope: Symbol("test"),
		key: "test",
		label: "Value",
		value,
		available: true,
		begin: () => ({ fieldKey: "test" }),
		commit: vi.fn<() => Promise<Result.Result<undefined>>>(() =>
			Promise.resolve(Result.succeed(undefined)),
		),
		end: vi.fn<() => Promise<Result.Result<undefined>>>(() =>
			Promise.resolve(Result.succeed(undefined)),
		),
	};
}

// Native customization must remain usable without bypassing field ownership or
// replacing the focus/input/blur behavior responsible for history grouping.
// Drive these events with the browser so handler composition follows native order.
describe("shared field native attributes", () => {
	it("forwards number attributes and composes focus/blur with queued editing", async () => {
		const value = field<number>(1),
			onfocus = vi.fn<() => void>(),
			onblur = vi.fn<() => void>(),
			oninput = vi.fn<() => void>();
		const page = await render(NumberField, {
			field: value,
			id: "custom-number",
			"data-testid": "amount",
			description: "Field help",
			"aria-describedby": "external-help",
			"aria-label": "Custom amount",
			class: "custom-control",
			style: "color: red",
			title: "Native title",
			inputmode: "numeric",
			max: 20,
			onfocus,
			onblur,
			oninput,
		});
		const input = requireInstance(
			page.getByTestId("amount").element(),
			HTMLInputElement,
		);
		expect(input.id).toBe("custom-number");
		// aria-label supplies the accessible name while the visible native label
		// remains associated with the customized ID and still targets this input.
		expect(
			page.getByRole("spinbutton", { name: "Custom amount" }).element(),
		).toBe(input);
		expect(
			[...(input.labels ?? [])].find((label) => label.textContent === "Value")
				?.control,
		).toBe(input);
		expect(input.getAttribute("aria-describedby")).toBe(
			"external-help custom-number-feedback",
		);
		expect(input.classList.contains("custom-control")).toBe(true);
		expect(input.style.color).toBe("red");
		expect(input.title).toBe("Native title");
		expect(input.max).toBe("20");
		await userEvent.click(input);
		await userEvent.fill(input, "2");
		await userEvent.tab();
		await expect
			.poll(() => value.commit)
			.toHaveBeenCalledWith(2, expect.anything() as unknown);
		expect(value.end).toHaveBeenCalledTimes(1);
		expect(onfocus).toHaveBeenCalledTimes(1);
		expect(onblur).toHaveBeenCalledTimes(1);
		expect(oninput).toHaveBeenCalledTimes(1);
		await page.unmount();
	});
	it("forwards text attributes while retaining controlled value and label", async () => {
		const value = field<string>("Old"),
			onblur = vi.fn<() => void>();
		const page = await render(TextField, {
			field: value,
			id: "custom-text",
			"data-testid": "name",
			placeholder: "Name",
			maxlength: 40,
			autocomplete: "off",
			onblur,
		});
		const input = requireInstance(
			page.getByTestId("name").element(),
			HTMLInputElement,
		);
		expect(input.placeholder).toBe("Name");
		expect(input.maxLength).toBe(40);
		expect(page.getByLabelText("Value").element()).toBe(input);
		await userEvent.fill(input, "New");
		await userEvent.tab();
		await expect
			.poll(() => value.commit)
			.toHaveBeenCalledWith("New", expect.anything() as unknown);
		expect(onblur).toHaveBeenCalledTimes(1);
		await page.unmount();
	});
	it("composes native select handlers with its discrete field command", async () => {
		const value = {
			...field<string>("a"),
			options: [
				{ value: "a", label: "First" },
				{ value: "b", label: "Second" },
			],
		};
		const onchange = vi.fn<() => void>();
		const page = await render(SelectField, {
			field: value,
			id: "custom-select",
			"data-testid": "choice",
			"aria-describedby": "external",
			description: "Options",
			onchange,
			class: "custom-select",
		});
		const select = page.getByTestId("choice").element();
		expect(select.getAttribute("aria-describedby")).toBe(
			"external custom-select-feedback",
		);
		expect(page.getByLabelText("Value").element()).toBe(select);
		await userEvent.selectOptions(select, "b");
		await expect
			.poll(() => value.commit)
			.toHaveBeenCalledWith("b", expect.anything() as unknown);
		expect(onchange).toHaveBeenCalledTimes(1);
		await page.unmount();
	});
	it("forwards checkbox attributes without allowing availability to be overridden", async () => {
		const value = {
			...field<boolean>(false),
			available: false,
			reason: "Unavailable",
		};
		const page = await render(CheckboxField, {
			field: value,
			"data-testid": "flag",
			disabled: false,
			title: "Native checkbox",
		});
		const input = requireInstance(
			page.getByTestId("flag").element(),
			HTMLInputElement,
		);
		expect(input.disabled).toBe(true);
		expect(input.title).toBe("Native checkbox");
		expect(page.getByText("Unavailable").element().id).toBe(
			input.getAttribute("aria-describedby"),
		);
		await page.unmount();
	});
	it("keeps MutationError's constructor and typed failure when yielded directly", async () => {
		const error = new MutationError("Expected rejection");
		let finalized = false;
		const result = await Effect.runPromise(
			Effect.result(
				Effect.scoped(
					Effect.gen(function* () {
						// Directly yielding an expected error must still release its Effect scope.
						yield* Effect.addFinalizer(() =>
							Effect.sync(() => {
								finalized = true;
							}),
						);
						return yield* error;
					}),
				),
			),
		);
		expect(Result.isFailure(result)).toBe(true);
		// Require the expected scenario state so this test cannot silently skip its assertions.
		expect.assert(
			Result.isFailure(result),
			"Expected the scenario fixture to be available",
		);
		expect(result.failure).toBe(error);
		expect(finalized).toBe(true);
		expect(error).toBeInstanceOf(Error);
		expect(error._tag).toBe("MutationError");
		expect(error.message).toBe("Expected rejection");
	});
});

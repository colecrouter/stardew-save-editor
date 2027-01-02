import { Schema } from "effect";

// Workers send facts only. Each rule owns its parameters, so a missing
// identifier or count is caught before the report reaches the editor.
const farmer = Schema.Struct({ name: Schema.String, index: Schema.Finite });
const diagnostic = Schema.Union([
	Schema.Struct({ code: Schema.Literal("missing-save") }),
	Schema.Struct({
		code: Schema.Literal("unsupported-version"),
		version: Schema.String,
	}),
	Schema.Struct({ code: Schema.Literal("invalid-id") }),
	Schema.Struct({
		code: Schema.Literal("invalid-season"),
		value: Schema.NullOr(Schema.String),
	}),
	Schema.Struct({ code: Schema.Literal("invalid-day"), value: Schema.String }),
	Schema.Struct({
		code: Schema.Literal("day-range"),
		day: Schema.Finite,
		max: Schema.Finite,
	}),
	Schema.Struct({ code: Schema.Literal("invalid-year"), value: Schema.String }),
	Schema.Struct({ code: Schema.Literal("year-range"), year: Schema.Finite }),
	Schema.Struct({
		code: Schema.Literal("unexpected-snow"),
		season: Schema.Literals(["spring", "summer", "fall"]),
	}),
	Schema.Struct({ code: Schema.Literal("missing-player") }),
	Schema.Struct({ code: Schema.Literal("unnamed-player") }),
	Schema.Struct({ code: Schema.Literal("unnamed-farm") }),
	Schema.Struct({ code: Schema.Literal("missing-spouse") }),
	Schema.Struct({ code: Schema.Literal("nil-farmer") }),
	Schema.Struct({
		code: Schema.Literal("money-range"),
		farmer: farmer,
		value: Schema.String,
	}),
	Schema.Struct({
		code: Schema.Literal("negative-money"),
		farmer: farmer,
		amount: Schema.Finite,
	}),
	Schema.Struct({
		code: Schema.Literal("stat-range"),
		farmer: farmer,
		stat: Schema.NullOr(Schema.String),
		value: Schema.String,
	}),
	Schema.Struct({ code: Schema.Literal("nil-location") }),
	Schema.Struct({ code: Schema.Literal("no-locations") }),
	Schema.Struct({
		code: Schema.Literal("missing-location"),
		location: Schema.String,
	}),
	Schema.Struct({ code: Schema.Literal("invalid-bundle"), key: Schema.String }),
	Schema.Struct({
		code: Schema.Literal("duplicate-bundle"),
		id: Schema.Finite,
	}),
	Schema.Struct({ code: Schema.Literal("pending-recipe"), key: Schema.String }),
	Schema.Struct({ code: Schema.Literal("empty-reward") }),
	Schema.Struct({ code: Schema.Literal("invalid-reward"), key: Schema.String }),
	Schema.Struct({ code: Schema.Literal("room-count"), count: Schema.Finite }),
	Schema.Struct({ code: Schema.Literal("missing-bundle"), id: Schema.Finite }),
	Schema.Struct({
		code: Schema.Literal("invalid-quality"),
		count: Schema.Finite,
	}),
	Schema.Struct({
		code: Schema.Literal("unusual-quality"),
		count: Schema.Finite,
	}),
	Schema.Struct({ code: Schema.Literal("empty-stack"), count: Schema.Finite }),
]);
export type SaveDiagnostic = typeof diagnostic.Type;

// Separate lists preserve severity, order and repeated occurrences. Only
// errors block export. Both import transports and rejection use this schema.
export const validationSchema = Schema.Struct({
	valid: Schema.Boolean,
	errors: Schema.mutable(Schema.Array(diagnostic)),
	warnings: Schema.mutable(Schema.Array(diagnostic)),
});
export type SaveReport = typeof validationSchema.Type;

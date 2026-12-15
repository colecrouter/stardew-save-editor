import {
	copyFileSync,
	cpSync,
	mkdirSync,
	mkdtempSync,
	writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { crc32, deflateSync } from "node:zlib";

import { characters } from "../../src/lib/editor/relationships/NPCs.ts";
import atlasSizes from "../../src/lib/ui/art/ui-atlas-sizes.json";
import achievementSources from "../../static/assets/achievements/sources.json";
// This setup pairs fixture images with fixture catalogs before the app runs.
// oxlint-disable-next-line resource-imports/generated-inputs
import buildingSprites from "../fixtures/building-sprites.json";
// oxlint-disable-next-line resource-imports/generated-inputs
import dimensions from "../fixtures/dimensions.json";

const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

function pngChunk(kind: string, data: Buffer): Buffer {
	// PNG stores the payload length first and checksums the type and data.
	const payload = Buffer.concat([Buffer.from(kind), data]);
	const length = Buffer.alloc(4);
	length.writeUInt32BE(data.length);
	const checksum = Buffer.alloc(4);
	checksum.writeUInt32BE(crc32(payload));
	return Buffer.concat([length, payload, checksum]);
}

function fixturePng(
	width: number,
	height: number,
	samplePalette = false,
): Buffer {
	// Flat RGB rows compress well, even for sheets with large crop coordinates.
	// Each row starts with a filter byte, followed by three bytes per pixel.
	const header = Buffer.alloc(13);
	header.writeUInt32BE(width);
	header.writeUInt32BE(height, 4);
	header[8] = 8;
	header[9] = 2;
	const stride = 1 + width * 3;
	const pixels = Buffer.alloc(stride * height);
	for (let row = 0; row < height; row++) {
		const start = row * stride + 1; // Leave the per-row filter byte at zero.
		pixels.fill(Buffer.from([171, 103, 35]), start, start + width * 3);
	}
	if (samplePalette) {
		// Give palette 1 a unique color so an off-by-one in either axis fails.
		pixels.set([35, 103, 171], 1 + 7 * 3);
	}
	return Buffer.concat([
		pngSignature,
		pngChunk("IHDR", header),
		pngChunk("IDAT", deflateSync(pixels)),
		pngChunk("IEND", Buffer.alloc(0)),
	]);
}

export function makeFixtureAssets(outDir: string): string {
	// Kit reads this directory for both AssetPath generation and runtime lookup.
	// Each process starts with its own tree so parallel checks and browser tests
	// never share a partially written manifest or see old fixture filenames.
	const parent = join(outDir, "fixture-assets");
	mkdirSync(parent, { recursive: true });
	const root = mkdtempSync(join(parent, `${process.pid}-`));
	const destination = (path: string) => {
		const file = join(root, path);
		mkdirSync(dirname(file), { recursive: true });
		return file;
	};
	const png = (path: string, width = 16, height = 16) => {
		writeFileSync(destination(path), fixturePng(width, height));
	};
	const jpeg = (path: string) => {
		copyFileSync("tests/fixtures/solid-color.jpg", destination(path));
	};

	// Keep first-party UI art and the robots policy in the fixture build.
	cpSync("static/img/ui", join(root, "img/ui"), { recursive: true });
	copyFileSync("static/img/github.svg", destination("img/github.svg"));
	copyFileSync("static/robots.txt", destination("robots.txt"));
	jpeg("img/wallpaper.jpg");
	png("img/favicon.png");
	png("img/summary.png");

	// Use the catalog geometry for crop tests. The original artwork bytes never
	// enter this tree, and unlisted paths still exercise the missing-image fallback.
	for (const [name, size] of dimensions) {
		// JSON imports infer arrays here. Reject a malformed row before making
		// any fixture whose path or dimensions would misrepresent the catalog.
		if (typeof name !== "string" || typeof size !== "object") {
			throw new Error("Expected a fixture texture name and dimensions");
		}
		png(`assets/${name}`, size.width, size.height);
	}
	for (const { texture, textureSize } of buildingSprites) {
		png(`assets/buildings/${texture}`, textureSize.X, textureSize.Y);
	}
	for (const [path, size] of Object.entries(atlasSizes)) {
		png(path, size.width, size.height);
	}
	for (const gender of ["male", "female"]) {
		for (const layer of ["", "_arms", "_boots", "_other"]) {
			png(`img/${gender}_farmer${layer}.png`, layer === "_boots" ? 64 : 48, 32);
		}
	}
	for (const name of characters) {
		png(`assets/portraits/${name}.png`, 64, 64);
	}
	// Size the remaining sprites to include the crops drawn by the UI.
	for (const name of ["Baby", "Baby_dark"]) {
		png(`assets/${name}.png`, 88, 192);
	}
	for (const name of [
		"Toddler",
		"Toddler_dark",
		"Toddler_girl",
		"Toddler_girl_dark",
	]) {
		png(`assets/${name}.png`, 64, 192);
	}
	png("assets/Billboard.png", 338, 512);
	png("assets/Cursors_1_6.png", 512, 512);

	for (const [name, width, height] of [
		["Flooring", 256, 256],
		["hoeDirt", 192, 64],
		["fruitTrees", 432, 720],
		["bushes", 128, 352],
		["grass", 66, 240],
		["Fence1", 48, 352],
		["Fence2", 48, 352],
		["Fence3", 48, 352],
		["Fence5", 48, 352],
		["tree1_spring", 144, 160],
		["tree2_spring", 144, 160],
		["tree3_spring", 144, 160],
		["tree_palm", 48, 160],
		["mushroom_tree", 144, 160],
		["tree8_spring", 48, 160],
		["tree_palm2", 96, 160],
		["tree1_greenRain", 144, 160],
		["tree2_greenRain", 144, 160],
		["tree3_greenRain", 48, 160],
		["mystic_tree", 48, 160],
	] as const) {
		png(`assets/farm-maps/${name}.png`, width, height);
	}
	// The synthetic layouts use one tile per sheet and reuse that tile across layers.
	for (const name of ["one", "two", "three", "four"]) {
		png(`assets/farm-maps/${name}.png`);
	}
	// Palette 1 samples column 7 of the first row.
	writeFileSync(destination("assets/daybg.png"), fixturePng(8, 2, true));
	for (const { locked, unlocked } of Object.values(
		achievementSources.achievements,
	)) {
		jpeg(`assets/achievements/${locked.file}`);
		jpeg(`assets/achievements/${unlocked.file}`);
	}
	return root;
}

import { calendarFarmFixture } from "./farm.ts";

export function communityCenterFixture(
	additionalBundles: ReadonlyArray<
		readonly [room: string, id: number, value: string, slots: number]
	> = [],
) {
	const document = calendarFarmFixture();
	const game = document.SaveGame;
	// Define the complete Crafts Room so the last-bundle case reaches its
	// restoration and mail logic. Leave extra empty donation slots as saved games do.
	const bundles = [
		[
			13,
			"Spring Foraging/O 495 30/16 1 0 18 1 0 20 1 0 22 1 0/0///Spring Foraging",
			12,
		],
		[14, "Summer Foraging/O 496 30/396 1 0 398 1 0 402 1 0/3", 9],
		[15, "Fall Foraging/O 497 30/404 1 0 406 1 0 408 1 0 410 1 0/2", 12],
		[16, "Winter Foraging/O 498 30/412 1 0 414 1 0 416 1 0 418 1 0/6", 12],
		[17, "Construction/BO 114 1/388 99 0 388 99 0 390 99 0 709 10 0/4", 12],
		[
			19,
			"Exotic Foraging/O 235 5/88 1 0 90 1 0 78 1 0 420 1 0 422 1 0 724 1 0 725 1 0 726 1 0 257 1 0/1/5",
			27,
		],
	] as const;
	// Optional rows keep other rooms available only to cases that exercise them.
	const definitions = [
		...bundles.map(
			([id, value, slots]) => ["Crafts Room", id, value, slots] as const,
		),
		...additionalBundles,
	];
	game.bundleData = definitions.map(([room, id, value]) => ({
		key: `${room}/${id}`,
		value,
	}));
	const center = {
		$type: "StardewValley.Locations.CommunityCenter" as const,
		name: "CommunityCenter",
		bundles: definitions.map(([, key, , slots]) => ({
			key,
			value: Array.from({ length: slots }, () => false),
		})),
		bundleRewards: definitions.map(([, key]) => ({ key, value: false })),
		areasComplete: [false, false, false, false, false, false],
	};
	game.locations?.push(center);
	// The room completion step expects both the current mail and pending queue.
	for (const farmer of [game.player, ...game.farmhands]) {
		farmer.mailReceived = [];
		farmer.mailForTomorrow = [];
	}
	return document;
}

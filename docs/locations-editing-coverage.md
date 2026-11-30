# Locations editing coverage

This inventory covers outdoor Farm edits through the Locations editor. It starts
with the generated save unions and checks which records the editor can select
and mutate. A saved class can represent several item or building definitions.
Rendering and hit testing are tracked in the [rendering checklist](locations-rendering-checklist.md).
See [placement rules](locations-placement-rules.md) for collision and copy policy
and the [placed object audit](locations-object-requirements.md) for item-specific requirements.

## Placed objects and furniture

| Saved class or item family                                                                             | Place                                                | Remove                           | Move                                                                    | Copy                                                                                    |
| ------------------------------------------------------------------------------------------------------ | ---------------------------------------------------- | -------------------------------- | ----------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| `Object`, `ColoredObject`                                                                              | Keg, Furnace and Preserves Jar in empty object slots | Debris and idle palette machines | Ordinary records supported. Tappers and custom data excluded            | Allowlisted base-class machines only                                                    |
| `Fence` including gates                                                                                | Plain fences on empty tiles                          | Plain fences without attachments | Known fences and gates, including a supported torch attachment          | Same, with condition, gate state and attachment preserved                               |
| `Torch`                                                                                                | Needed                                               | Needed                           | Supported                                                               | Supported as a fence attachment. Standalone copy needed                                 |
| `Chest`                                                                                                | Needed                                               | Contents policy needed           | Local wood, stone and large chests                                      | Same, with separate storage and copied contents                                         |
| `WoodChipper`, `Cask`, `CrabPot`, `IndoorPot`, `MiniJukebox`, `Workbench`                              | Needed                                               | Needed                           | Definition-specific review                                              | Definition-specific review                                                              |
| `BreakableContainer`, `ItemPedestal`, `Mannequin`, `Phone`, `Sign`, `Trinket`, `Wallpaper`             | Confirm which are valid Farm placements              | Needed for valid placements      | Needed for valid placements                                             | Review owned contents and special behavior                                              |
| `Furniture`, `BedFurniture`, `FishTankFurniture`, `RandomizedPlantFurniture`, `StorageFurniture`, `TV` | Needed                                               | Contents policy needed           | Supported in the furniture list with readable bounds and no custom data | Base `Furniture` with independently clonable state only. Specialized classes need rules |
| Furniture classes stored in the object dictionary                                                      | Needed                                               | Needed                           | Unsupported by the object handler                                       | Unsupported by the object handler                                                       |

The [group operations](../src/lib/editor/location-group-move.ts) list Wood
Chipper by item ID for Copy, but the predicate requires the base `Object` class.
A `WoodChipper` record fails both operations. Ordinary décor, standalone torches
and colored objects also have a Move path and lack a Copy path. These are good
first cases for expanding coverage.

The machine catalog has 13 definitions outside the copy allowlist. Cask, the
three incubators, Tapper and Heavy Tapper need location or dependency rules.
Review Bee House, Solar Panel, Lightning Rod, Mushroom Log, and the Statues of
True Perfection, Endless Fortune and Perfection for placement requirements and
whether their production state can be duplicated independently. Test actual
serialized classes as well as the item IDs. Shared or special chests need an
explicit policy for storage ownership before either group operation accepts them.

## Terrain

| Saved class                  | Place                                                       | Remove                                              | Move and Copy                                                                                                          |
| ---------------------------- | ----------------------------------------------------------- | --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `Flooring`                   | Known materials, with empty, overwrite and replace behavior | Selected known materials                            | Known materials without custom data                                                                                    |
| `Grass`                      | Needed                                                      | Supported for eligible grass                        | Needed                                                                                                                 |
| `Tree`                       | Needed                                                      | Eligible untapped wild trees                        | Handle tree and tapper together, with a policy for touching either footprint                                           |
| `FruitTree`                  | Needed                                                      | Needed                                              | Preserve growth and fruit state and check destination rules                                                            |
| `HoeDirt` and embedded crops | Till and vanilla outdoor seed palette supported             | Bare soil can be untilled. Crop removal needs rules | Define whether cultivated plots and crops travel together. Preserve growth, water and fertilizer state where supported |
| `ResourceClump`              | Decide which clumps can be placed                           | Eligible debris clumps                              | Review footprints, spawn rules and overlapping records                                                                 |
| `GiantCrop`                  | Needed if supported as a placeable crop                     | Needed                                              | Review multi-tile footprints and crop state                                                                            |
| `Bush`, `CosmeticPlant`      | Distinguish saved features from fixed map scenery           | Review saved features                               | Review saved features and footprints                                                                                   |

Check `terrainFeatures`, `largeTerrainFeatures` and `resourceClumps` separately.
The latter two can carry Bush and ResourceClump or GiantCrop respectively.
Non-floor terrain can block a destination. The selection summary shows which
terrain markers will stay in place, which operations are blocked, and how many
records an available operation will transfer. Unknown saved footprints block
placement and are surfaced in the summary.

## Buildings and associated records

- **Move and Copy.** `Coop`, `Big Coop` and `Deluxe Coop`. Supported copies carry
  independently validated interior state into fresh building and interior
  identities and start with an empty animal roster.
- **Move only.** `Barn`, `Big Barn`, `Deluxe Barn`, `Shed`, `Big Shed`, `Silo`,
  `Well`, `Mill`, `Stable`, `Fish Pond`, `Slime Hutch`, `Junimo Hut`, `Earth Obelisk`,
  `Water Obelisk`, `Desert Obelisk`, `Island Obelisk` and `Gold Clock`.
  This is an allowlist of building definitions with footprint and saved-state
  checks. Review Copy for each, especially Barn residents, Stable horse
  ownership, Fish Pond state, and Mill and Junimo Hut storage or dependencies.
- **Move and Copy still need a policy.** `Cabin`, `Farmhouse`, `Greenhouse`,
  `Shipping Bin` and `Pet Bowl`. Review player homes, map-bound entrances,
  shipping access, and pet ownership individually.
- **Place and Remove.** No general building tools. Specify construction and
  upgrade state, unique buildings, interior contents, references and residents
  before allowing creation or demolition.
- **Saved classes to cover.** `Building`, `Barn`, `Coop`, `FishPond`,
  `GreenhouseBuilding`, `JunimoHut`, `Mill`, `PetBowl`, `ShippingBin` and
  `Stable`. Exercise the definitions carried by the base class individually.
- **Residents and opaque records.** Animals and characters are independent
  entities. Move preserves supported buildings' existing associations and Copy
  never duplicates residents. Preserve opaque and unsupported modded records.
  Review the entire cloned interior for independent state, including
  `largeTerrainFeatures` and `resourceClumps`, which currently lack the
  explicit copy-state checks applied to objects, furniture and terrain features.

## Remaining work in order

1. **Account for the selection.** The toolbar summarizes touched records and
   lists the reasons an operation is unavailable before picking a destination.
   The coverage test checks new generated save classes and building definitions
   against this inventory. Add item-specific policies as support expands.
2. **Finish everyday object editing.** Plain fences and the three idle palette
   machines support Place, Remove, and same-family Replace. Expand the palette
   and add ordinary object and furniture removal with owned-contents behavior.
   Expand Move and Copy together for ordinary décor, torches, furniture
   subtypes, and production machines where their state permits it. Add gate
   placement and decide how replacement handles attachments.
3. **Finish ground editing.** Ground supports Till, seasonal Plant, Water, and safe Untill.
   Extend it to crop, tree, grass and multi-tile terrain edits. Keep the obstacle presets and
   flooring controls within the shared selection workflow.
4. **Finish building editing.** Extend Copy to buildings with well-understood
   ownership first. Specify special-building movement, creation and demolition
   individually. Extend indoor and cross-location editing once destination
   rules and references can be checked on both maps.
5. **Verify the complete workflow.** Test selection, preview, atomic Apply, Undo,
   export and reimport with representative records and mixed selections. Check
   serialized saves in-game, especially coops, storage, held machine outputs
   and buildings with references. Exercise compact touch layouts and supported
   map asset delivery before widening availability.

Coverage above is based on the generated save format, local game data and the
current command handlers. An isolated edited save loaded in Stardew Valley and
displayed the three placeable machines outside the farmhouse. In-game production
and broader per-family round trips are still outstanding.

# Locations editing coverage

This inventory covers outdoor Farm edits through the Locations editor. It starts
with the generated save unions and checks which records the editor can select
and mutate. A saved class can represent several item or building definitions.
Rendering and hit testing are tracked in the [rendering checklist](locations-rendering-checklist.md).
See [placement rules](locations-placement-rules.md) for collision and copy policy
and the [placed object audit](locations-object-requirements.md) for item-specific requirements.

## Placed objects and furniture

| Saved class or item family                                                                              | Place                                    | Remove                                                                 | Move                                                                    | Copy                                                                          |
| ------------------------------------------------------------------------------------------------------- | ---------------------------------------- | ---------------------------------------------------------------------- | ----------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `Object`, `ColoredObject`                                                                               | Verified outdoor machines and décor      | Debris and supported palette objects                                   | Ordinary records and attached tappers supported. Custom data excluded   | Verified machines, sprinklers and décor, including colored variants           |
| `Fence` including gates                                                                                 | Fences and gates                         | Fences and gates, with attachment confirmation                         | Known fences and gates, including a supported torch attachment          | Same, with condition, gate state and attachment preserved                     |
| `Torch`                                                                                                 | Vanilla Torch                            | Vanilla Torch                                                          | Supported                                                               | Standalone and fence attachments supported                                    |
| `Chest`                                                                                                 | Wood, stone and large local chests       | Local chests and shared endpoints, with confirmation when needed       | Local wood, stone and large chests, plus shared endpoints               | Separate storage for local chests. Shared endpoints keep their inventory link |
| `WoodChipper`, `Cask`, `CrabPot`, `IndoorPot`, `MiniJukebox`                                            | Garden Pot                               | Empty, unamended Garden Pots                                           | Wood Chipper, empty Garden Pot, and Mini-Jukebox supported              | Wood Chipper, empty Garden Pot, and Mini-Jukebox supported                    |
| `BreakableContainer`, `ItemPedestal`, `Mannequin`, `Phone`, `Sign`, `Workbench`, `Trinket`, `Wallpaper` | Wood, stone and dark signs               | Wood, stone and dark signs, with owned state confirmation              | Wood, stone and dark signs, Phone and Workbench supported               | Wood, stone and dark signs, Phone and Workbench supported                     |
| `Furniture`, `BedFurniture`, `FishTankFurniture`, `RandomizedPlantFurniture`, `StorageFurniture`, `TV`  | Outdoor chairs and benches with rotation | Portable furniture with owned-state confirmation. Beds stay protected. | Supported in the furniture list with readable bounds and no custom data | Portable furniture with independent contents. Beds need location rules        |
| Furniture classes stored in the object dictionary                                                       | Needed                                   | Needed                                                                 | Unsupported by the object handler                                       | Unsupported by the object handler                                             |

Place search includes supported objects, flooring, seeds, trees, grass, large
obstacles, outdoor seating, and starter buildings. Selecting a result opens the matching placement controls
using the current map selection. Placement gaps
from the game data and placement handlers include:

- Outdoor fixtures with their own constructor or placement check, such as
  other location-specific fixtures. Torches, Garden Pots, Workbenches, and
  Crab Pots are placeable. Crab Pots require a valid run of water. Sprinkler placement uses the
  same map restriction as Move and Copy.
- Machine initialization and location effects, such as Bee Houses and Worm
  Bins with a placement trigger, and Mini-Jukeboxes with a location counter.
- Furniture beyond the supported chairs and benches, plus special storage
  and beds that have their own saved state.
- Terrain and buildings use their own records and placement checks. Inventory
  items without a map placement action stay out of the catalog.

The [group operations](../src/lib/editor/locations/group-move.ts) preserve owned
state for Wood Chippers, signs, storage furniture and fish tanks. Bee Houses,
Solar Panels, Lightning Rods and Mushroom Logs keep their saved output or
processing state. Stardew evaluates future production at the new location.

Sprinkler moves and copies honor the map's `NoSprinklers` rule and preserve
attachments. Copy registers new Mini-Jukeboxes against the farm's existing
track. Casks, planted pots, incubators and special statues need explicit rules
for location or world state. Shared chests keep their team inventory link on Move and Copy. Other special chests need dedicated rules.

## Terrain

| Saved class                  | Place                                                       | Remove                                                 | Move and Copy                                                               |
| ---------------------------- | ----------------------------------------------------------- | ------------------------------------------------------ | --------------------------------------------------------------------------- |
| `Flooring`                   | Known materials, with empty, overwrite and replace behavior | Selected known materials                               | Known materials without custom data                                         |
| `Grass`                      | Regular and blue grass starters                             | Supported for eligible grass                           | Move and Copy preserve type and density                                     |
| `Tree`                       | Wild seeds and mature trees                                 | Eligible untapped wild trees                           | Move and Copy include the attached tapper                                   |
| `FruitTree`                  | Vanilla saplings and mature trees                           | Vanilla trees; confirm stored fruit                    | Move and Copy preserve growth and fruit. Saplings need clearance            |
| `HoeDirt` and embedded crops | Till and vanilla outdoor seed palette supported             | Remove crops preserves soil. Bare soil can be untilled | Move and Copy carry crops, growth, moisture and fertilizer                  |
| `ResourceClump`              | Large stumps, logs and boulders                             | Eligible debris clumps                                 | Move and Copy use the saved footprint                                       |
| `GiantCrop`                  | Needed if supported as a placeable crop                     | Fully selected vanilla giant crops                     | Move and Copy use the saved footprint and preserve bare soil underneath     |
| `Bush`, `CosmeticPlant`      | Distinguish saved features from fixed map scenery           | Fully selected vanilla outdoor bushes                  | Move and Copy support vanilla outdoor bushes. Cosmetic plants stay in place |

Fruit-tree removal discards stored fruit only after confirmation. Clearing a
giant crop preserves tilled soil beneath it.

Check `terrainFeatures`, `largeTerrainFeatures` and `resourceClumps` separately.
The latter two can carry Bush and ResourceClump or GiantCrop respectively.
Terrain outside the moving group can block a destination. The selection summary shows which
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
- **Place.** Coop, Barn, Shed, Silo, and Well can be placed as completed
  buildings without spending gold or materials. New interiors start empty
  except for built-in fixtures such as the feed hopper.
- **Remove (deferred).** Buildings remain non-removable. Revisit demolition
  alongside a potential Buildings and Animals page rework. The editor needs a
  way to transfer existing animals to compatible buildings with room, updating
  their saved home and both buildings' resident lists together. Before enabling
  demolition, decide how to handle remaining residents, interior contents,
  shared resources, and other save references to the building.
- **Saved classes to cover.** `Building`, `Barn`, `Coop`, `FishPond`,
  `GreenhouseBuilding`, `JunimoHut`, `Mill`, `PetBowl`, `ShippingBin` and
  `Stable`. Exercise the definitions carried by the base class individually.
- **Residents and opaque records.** Animals and characters are independent
  entities. Move preserves supported buildings' existing associations and Copy
  never duplicates residents. Preserve opaque and unsupported modded records.
  Review the entire cloned interior for independent state, including
  `largeTerrainFeatures` and `resourceClumps`, which currently lack the
  explicit copy-state checks applied to objects, furniture and terrain features.

### Hidden contents

Tile inspection opens supported local inventories at their saved owner paths,
including direct chests, machine-held chests, building-owned chests, and the
Enricher's single fertilizer slot. Confirm edits that discard hidden contents or attachments. Replacing a
sprinkler tier preserves its upgrade and the Enricher's fertilizer.

### Rotate a selection

A follow-up tool should rotate the selected layout around an explicit pivot,
relocate objects to their rotated tiles, and advance furniture orientation where
supported. Preview the resulting footprints and apply the rotation as one Undo
step after validating the full destination.

## Remaining work in order

1. **Account for the selection.** The toolbar summarizes touched records and
   lists the reasons an operation is unavailable before picking a destination.
   The coverage test checks new generated save classes and building definitions
   against this inventory. Add item-specific policies as support expands.
2. **Finish everyday object editing.** Place and same-family Replace cover
   fences, gates, a verified machine palette, simple décor and signs, and local chests.
   Remove covers those families, local chests, shared endpoints and portable furniture. Both tools
   confirm consequential batches. Extend coverage to additional equipment and
   furniture as their location and ownership rules are verified.
3. **Finish ground editing.** Ground supports Till, seasonal Plant, Water, Remove crops, and safe Untill.
   Move should carry everything in the selected area. Cultivated plots move
   and copy with crops, growth, moisture and fertilizer to clear diggable ground. Objects over the
   farmhouse remain an open placement case. Grass starters, wild trees and fruit trees can be planted. Extend ground tools to
   multi-tile terrain edits. Keep the obstacle presets and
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

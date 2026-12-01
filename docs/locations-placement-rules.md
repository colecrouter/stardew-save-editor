# Farm placement rules

- Flooring and placed objects occupy separate save dictionaries. An ordinary
  placed object can share a tile with flooring when the map and other saved
  footprints allow it. Moving a chest or placing a fence preserves the path. Place, Move, and Copy
  can put flooring beneath existing objects or furniture.
- A tile has one placed-object slot. The Objects palette places fences, closed
  gates, simple décor, signs and verified outdoor machines into empty slots,
  including along a selection perimeter. Gates need adjacent fences to operate
  in game. Machines start idle and signs empty.
- Replace swaps an explicit source type for a different type in the same family
  (fences and gates, machines, or décor and signs). The replacement starts
  fresh and preserves flooring under the source.
- Local chest replacement carries its item stacks into the new chest. The
  preview excludes chests with more occupied slots than the destination holds
  (36 regular, 70 large). Shared chests are outside local chest replacement.
- Remove and Replace request one confirmation for the batch when it discards
  owned data, such as chest contents, a fence attachment, sign displays or
  messages, or a machine batch. A shared chest's team inventory persists.
  Removing the last known placed access point to that inventory also asks for
  confirmation. Custom or unrecognized data and objects that require unsupported
  location cleanup stay protected.
- Remove Objects includes portable furniture saved in the furniture list when
  the full footprint is selected. The same batch confirmation names displayed
  and stored items. Beds and fixtures with custom or linked state stay protected.
- Trees, crops, furniture, buildings, and other saved footprints can block that
  slot. Special items use their own rules, such as a tapper requiring a tree.
  Building footprints and door approaches have their own placement checks.
- The map preview checks static scenery and saved occupancy. Apply uses the
  preview's save revision and checks saved occupancy again before writing.
  An area placement is one undoable edit.
- Move translates the selected paths, cultivated soil, movable furniture, ordinary placed objects
  and supported vanilla buildings together. The selected rectangle's top-left
  anchors the destination, including any empty margin. A selection touching
  part of a building or piece of furniture includes its full footprint.
- Vacated footprints may be reused. Flooring can share tiles with objects,
  furniture, and compatible buildings. Door approaches must stay walkable.
  Terrain outside the moving group stays in place.
- Any unsupported selected record or blocked destination prevents the entire
  move. A successful move preserves machine state, storage, building interiors,
  residents and furniture rotation, and applies as one Undo step.
- Move and Copy transfer ordinary tilled soil with its crop, growth, moisture,
  and fertilizer. Destinations need clear diggable ground. Objects can travel
  with the bare soil they already share. Existing soil at the destination
  blocks placement unless the Move vacates that tile. Special and custom
  soils are protected.
- Move and Copy preserve vanilla wild and fruit trees, including growth, stump
  state, fruit and an attached tapper's production state. A tapper and its tree
  travel together. Young fruit trees need clear surrounding ground and space
  from other fruit trees. Temporary trees and unsupported records stay protected.
- Move and Copy include vanilla grass, outdoor bushes, resource clumps and
  giant crops. Multi-tile records use their full saved collision footprint.
  Grass can travel with an object already on it, and a giant crop can travel
  with selected bare soil underneath it. Custom terrain stays protected.
- Sprinkler moves and copies preserve attachments and honor the map's
  `NoSprinklers` property. Copied Mini-Jukeboxes increment the location count
  and use its existing track. Empty Garden Pots preserve their soil state.
- Portable fixture copies preserve owned state such as Wood Chipper inputs,
  sign displays, and contents in storage furniture and fish tanks. Beds rely on the game's wake-up
  fallback. Move preserves the saved sleep point, and bed copying remains
  deferred with indoor editing. Location-linked equipment needs separate rules.
- Move keeps a shared chest linked to its team inventory. Copy adds another
  endpoint to the same inventory without duplicating its contents.
- Copy keeps state that belongs to the selected record. A chest includes its
  contents, a machine includes its current batch and timer, and a fence or gate
  includes its condition and attachments. Copies get separate storage identities.
- Animals are independent residents. A copied coop keeps the building tier,
  interior layout and contents, but gets fresh building and interior identities
  and an empty animal roster. Original animals keep their home.
- Copy leaves source footprints occupied. Unsupported records, including
  shared storage and custom state the editor cannot duplicate independently,
  or a blocked destination stop the whole copy.

- Till adds dry soil on clear Back-layer tiles marked `Diggable`. Saved
  flooring, tree seeds, and other occupied tiles require a separate edit.
- Plant adds a fresh crop from the vanilla seasonal palette to empty ordinary soil
  in season. Existing crops and occupied tiles stay untouched. Moisture and
  fertilizer stay in place, and growth phases account for Speed-Gro and the
  host's Agriculturist profession. Trellises, seasonal forage, flower colors
  and paddies use their crop-specific save fields. Paddy crops near water start
  watered and receive the paddy growth bonus. Mixed seeds resolve to an in-season
  crop per tile. Cactus Seeds require a location that permits them.
- Ground places regular and blue grass starters and offers distinct actions
  for wild seeds and mature trees. Clear map-approved ground is required.
  Seeds start at stage zero; mature trees start at stage five and keep one
  tile of space from existing or newly placed mature wild trees.
- Fruit saplings and mature fruit trees are separate Ground actions. Both
  require space between tree trunks, and saplings also need clear surrounding
  ground. Saplings mature over 28 days. Mature trees start fruitless and
  produce on the game's normal schedule.
- Place large obstacle creates a vanilla large stump, log, or boulder on
  a clear 2×2 footprint. One selected tile anchors the top-left corner.
  An area selection packs nonoverlapping footprints within its bounds.
- Water changes dry ordinary soil to watered, preserving crops and fertilizer.
  The save retains the game's ordinary overnight moisture behavior.
- Remove crops clears the crop while keeping its soil, moisture and fertilizer.
  Special soil and records with custom soil or crop data stay in place.
- Untill removes bare, unfertilized soil in either ordinary moisture state.
  Planted, fertilized, and special or custom soil stay in place.

# Farm placement rules

- Flooring and placed objects occupy separate save dictionaries. An ordinary
  placed object can share a tile with flooring when the map and other saved
  footprints allow it. Moving a chest or placing a fence preserves the path.
- A tile has one placed-object slot. The first Objects palette places plain
  fence segments only into empty slots, including along a selection perimeter.
  Existing fences, gates, attached torches, and other object records stay intact.
- Trees, crops, furniture, buildings, and other saved footprints can block that
  slot. Special items use their own rules, such as a tapper requiring a tree.
  Building footprints and door approaches have their own placement checks.
- The map preview checks static scenery and saved occupancy. Apply uses the
  preview's save revision and checks saved occupancy again before writing.
  An area placement is one undoable edit.

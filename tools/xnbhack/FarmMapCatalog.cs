using System.Globalization;
using System.Xml.Linq;
using Newtonsoft.Json.Linq;

namespace AssetDump;

internal static class FarmMapCatalog
{
    // Farm.ClearGreenhouseGrassTiles applies these patches at the original
    // greenhouse anchor. Other vanilla layouts keep their base terrain.
    internal static XElement? RelocatedGreenhouse(string name, XElement farm, string source)
    {
        var placement = name switch
        {
            "Farm" or "Farm_Mining" or "Farm_Combat" => (Map: "Farm_Greenhouse_Dirt", X: 25, Y: 10),
            "Farm_FourCorners" => (Map: "Farm_Greenhouse_Dirt_FourCorners", X: 36, Y: 29),
            _ => (Map: "", X: 0, Y: 0),
        };
        if (placement.Map == "") return null;

        var patch = XElement.Load(Path.Combine(source, placement.Map + ".tmx"));
        // A map-defined greenhouse anchor takes precedence over the default.
        var anchor = MapProperty(farm, "GreenhouseLocation")?.Split(
            (char[]?)null, StringSplitOptions.RemoveEmptyEntries);
        int x = anchor == null ? placement.X : int.Parse(anchor[0], CultureInfo.InvariantCulture);
        int y = anchor == null ? placement.Y : int.Parse(anchor[1], CultureInfo.InvariantCulture);
        return ApplyTileOverride(farm, patch, x, y);
    }

    internal static XElement ApplyTileOverride(XElement farm, XElement patch, int x, int y)
    {
        var result = new XElement(farm);
        int width = RequiredInt(farm, "width");
        int height = RequiredInt(farm, "height");
        int patchWidth = RequiredInt(patch, "width");
        int patchHeight = RequiredInt(patch, "height");
        if (x < 0 || y < 0 || x + patchWidth > width || y + patchHeight > height)
            throw new InvalidDataException("Farm map override falls outside the farm.");

        // Give the patch independent GIDs so its indexed properties travel
        // with the art, even if both maps use the same image.
        var sheets = result.Elements("tileset").ToArray();
        int nextGid = sheets.Max(sheet => RequiredInt(sheet, "firstgid") + RequiredInt(sheet, "tilecount"));
        var patchGids = new Dictionary<int, int>();
        foreach (var sheet in patch.Elements("tileset"))
        {
            int first = RequiredInt(sheet, "firstgid");
            int count = RequiredInt(sheet, "tilecount");
            for (int tile = 0; tile < count; tile++) patchGids.Add(first + tile, nextGid + tile);
            var copy = new XElement(sheet);
            copy.SetAttributeValue("firstgid", nextGid);
            result.Elements("tileset").Last().AddAfterSelf(copy);
            nextGid += count;
        }

        // Stardew preserves a tile until a lower layer at the same coordinate
        // is overridden. Blank tiles above that replacement clear old scenery.
        var replaced = new bool[patchWidth * patchHeight];
        foreach (var layer in patch.Elements("layer"))
        {
            string? name = (string?)layer.Attribute("name");
            var target = result.Elements("layer").SingleOrDefault(l => (string?)l.Attribute("name") == name)
                ?? throw new InvalidDataException($"Farm map override layer is missing from the base map: {name}");
            var targetGids = ReadLayer(target, width, height);
            var sourceGids = ReadLayer(layer, patchWidth, patchHeight);
            for (int index = 0; index < sourceGids.Length; index++)
            {
                int gid = sourceGids[index];
                if (gid == 0 && !replaced[index]) continue;
                replaced[index] = true;
                int targetIndex = (y + index / patchWidth) * width + x + index % patchWidth;
                targetGids[targetIndex] = gid == 0 ? 0 : patchGids[gid];
            }
            target.Element("data")!.Value = "\n" + string.Join(",\n", targetGids.Chunk(width).Select(row => string.Join(",", row))) + "\n";
        }
        return result;
    }

    private static string? MapProperty(XElement map, string name) =>
        (string?)map.Element("properties")?.Elements("property")
            .FirstOrDefault(p => (string?)p.Attribute("name") == name)?.Attribute("value");

    private static int[] ReadLayer(XElement layer, int width, int height)
    {
        var data = layer.Element("data");
        var gids = data?.Value.Trim().Split(',');
        if ((string?)data?.Attribute("encoding") != "csv" || gids?.Length != width * height)
            throw new InvalidDataException("Unsupported farm tile layer.");
        return gids.Select(gid => int.Parse(gid, CultureInfo.InvariantCulture)).ToArray();
    }

    internal static (JObject Rules, JObject Art, string[] Sheets) Export(XElement map)
    {
        int width = RequiredInt(map, "width");
        int height = RequiredInt(map, "height");
        if (width < 1 || width > 110 || height < 1 || height > 110)
            throw new InvalidDataException("Unsupported farm map dimensions.");
        // The viewport draws orthogonal 16-pixel tiles from inline sheets.
        // Reject maps it cannot render before publishing their matching masks.
        if ((string?)map.Attribute("orientation") != "orthogonal" ||
            RequiredInt(map, "tilewidth") != 16 || RequiredInt(map, "tileheight") != 16)
            throw new InvalidDataException("Unsupported farm map projection.");
        // Paths contains spawn hints. The save owns actual spawned obstacles.
        // Read the remaining layers once, in the order used by the renderer.
        var layers = map.Elements("layer")
            .Where(layer => (string?)layer.Attribute("name") != "Paths")
            .Select(layer => (Name: (string?)layer.Attribute("name"), Gids: ReadLayer(layer, width, height)))
            .ToArray();
        if (!layers.Any(layer => layer.Name == "Back"))
            throw new InvalidDataException("Missing farm map ground layer.");
        var masks = new Dictionary<string, HashSet<int>>
        {
            ["placement"] = [], ["buildable"] = [], ["diggable"] = [], ["water"] = [],
            ["noCrabPots"] = [], ["noTrees"] = [], ["noGrass"] = [], ["noSprinklers"] = [],
        };
        var overlays = new HashSet<int>();
        // Translate indexed properties once. The CSV layers refer to global
        // tile IDs, which include each sheet's first GID.
        var properties = new Dictionary<int, Dictionary<string, string>>();
        var tilesets = new List<(int First, int Count, int Columns, string Filename)>();
        foreach (var sheet in map.Elements("tileset"))
        {
            int first = RequiredInt(sheet, "firstgid");
            int count = RequiredInt(sheet, "tilecount");
            int columns = RequiredInt(sheet, "columns");
            if (first < 1 || count < 1 || columns < 1 || first > int.MaxValue - count)
                throw new InvalidDataException("Unsupported farm tilesheet dimensions.");
            string? source = (string?)sheet.Element("image")?.Attribute("source");
            if (source == null || !System.Text.RegularExpressions.Regex.IsMatch(source, @"\A[a-zA-Z0-9_]+(?:\.png)?\z"))
                throw new InvalidDataException($"Unsupported farm tilesheet: {source ?? "unknown"}.");
            string filename = source.EndsWith(".png", StringComparison.Ordinal) ? source : source + ".png";
            // Greenhouse overrides can reference the same PNG with a second
            // range. A GID must still resolve to exactly one range.
            if (tilesets.Any(set => first < set.First + set.Count && set.First < first + count))
                throw new InvalidDataException("Overlapping farm tilesheet ranges.");
            tilesets.Add((first, count, columns, filename));
            foreach (var tile in sheet.Elements("tile"))
                properties[first + RequiredInt(tile, "id")] = tile.Descendants("property")
                    .ToDictionary(p => (string)p.Attribute("name")!, p => (string?)p.Attribute("value") ?? "");
        }
        foreach (var (name, gids) in layers)
        {
            for (int index = 0; index < gids.Length; index++)
            {
                int gid = gids[index];
                if (gid == 0) continue;
                if (!tilesets.Any(sheet => gid >= sheet.First && gid - sheet.First < sheet.Count))
                    throw new InvalidDataException($"Farm map tile {gid} is outside the exported tilesheets.");
                properties.TryGetValue(gid, out var tile);
                bool Has(string key) => tile?.ContainsKey(key) == true;
                string? Value(string key) => tile?.GetValueOrDefault(key);
                if (name != "Back")
                {
                    overlays.Add(index);
                    if (name == "Buildings" && Has("Passable")) masks["noCrabPots"].Add(index);
                    continue;
                }

                bool water = Has("Water");
                bool passable = Has("Passable");
                bool diggable = Has("Diggable") && !water && !passable;
                if (water) masks["water"].Add(index);
                if (diggable) masks["diggable"].Add(index);
                if (Value("NoSprinklers") == "T") masks["noSprinklers"].Add(index);
                string? spawn = Value("NoSpawn");
                if (spawn != null && !spawn.Equals("false", StringComparison.OrdinalIgnoreCase))
                {
                    // The game lets CanPlantTrees override NoSpawn for trees only.
                    if (spawn != "Grass" && Value("CanPlantTrees") != "T") masks["noTrees"].Add(index);
                    if (spawn != "Tree") masks["noGrass"].Add(index);
                }
                if (water || passable || Has("NoFurniture")) continue;
                masks["placement"].Add(index);
                string? buildable = Value("Buildable")?.ToLowerInvariant();
                if (buildable is "t" or "true" || (buildable is not ("f" or "false") && diggable))
                    masks["buildable"].Add(index);
            }
        }

        // Warp entrances reserve otherwise empty tiles, just like scenery.
        var warp = (MapProperty(map, "Warp") ?? "")
            .Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries);
        for (int index = 0; index + 4 < warp.Length; index += 5)
            if (int.TryParse(warp[index], out int x) && int.TryParse(warp[index + 1], out int y) &&
                x >= 0 && x < width && y >= 0 && y < height)
                overlays.Add(y * width + x);
        foreach (string key in new[] { "placement", "buildable", "diggable" }) masks[key].ExceptWith(overlays);

        var result = new JObject { ["width"] = width, ["height"] = height };
        // Adjacent indices usually share a rule. Store inclusive run pairs to
        // keep the streamed catalog compact and decode one layout at a time.
        foreach (var (key, mask) in masks)
        {
            var runs = new List<int>();
            foreach (int index in mask.Order())
                if (runs.Count > 0 && index == runs[^1] + 1) runs[^1] = index;
                else { runs.Add(index); runs.Add(index); }
            result[key] = new JArray(runs);
        }
        // Publish art and masks separately from the same validated tile data.
        // Commands can load masks without bringing in any scenery layers.
        var art = new JObject
        {
            ["width"] = width,
            ["height"] = height,
            ["tileSize"] = 16,
            ["tilesets"] = new JArray(tilesets.Select(set => new JObject
            {
                ["first"] = set.First, ["count"] = set.Count,
                ["columns"] = set.Columns, ["filename"] = set.Filename,
            })),
            ["layers"] = new JArray(layers.Select(layer => new JArray(layer.Gids))),
        };
        return (result, art, tilesets.Select(set => set.Filename).Distinct(StringComparer.Ordinal).ToArray());
    }

    private static int RequiredInt(XElement element, string name) =>
        (int?)element.Attribute(name) ?? throw new InvalidDataException($"Missing farm map attribute: {name}");
}

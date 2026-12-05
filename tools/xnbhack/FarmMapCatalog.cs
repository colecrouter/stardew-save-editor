using System.Globalization;
using System.Xml.Linq;
using Newtonsoft.Json.Linq;

namespace AssetDump;

internal static class FarmMapCatalog
{
    internal static JObject Rules(XElement map)
    {
        int width = RequiredInt(map, "width");
        int height = RequiredInt(map, "height");
        if (width < 1 || width > 110 || height < 1 || height > 110)
            throw new InvalidDataException("Unsupported farm map dimensions.");
        var masks = new Dictionary<string, HashSet<int>>
        {
            ["placement"] = [], ["buildable"] = [], ["diggable"] = [], ["water"] = [],
            ["noCrabPots"] = [], ["noTrees"] = [], ["noGrass"] = [], ["noSprinklers"] = [],
        };
        var overlays = new HashSet<int>();
        // Translate indexed properties once. The CSV layers refer to global
        // tile IDs, which include each sheet's first GID.
        var properties = new Dictionary<int, Dictionary<string, string>>();
        foreach (var sheet in map.Elements("tileset"))
        {
            int first = RequiredInt(sheet, "firstgid");
            foreach (var tile in sheet.Elements("tile"))
                properties[first + RequiredInt(tile, "id")] = tile.Descendants("property")
                    .ToDictionary(p => (string)p.Attribute("name")!, p => (string?)p.Attribute("value") ?? "");
        }
        foreach (var layer in map.Elements("layer"))
        {
            string? name = (string?)layer.Attribute("name");
            if (name == "Paths") continue; // The save owns actual spawned obstacles.
            var data = layer.Element("data");
            var gids = data?.Value.Trim().Split(',');
            if ((string?)data?.Attribute("encoding") != "csv" || gids?.Length != width * height)
                throw new InvalidDataException("Unsupported farm tile layer.");
            for (int index = 0; index < gids.Length; index++)
            {
                int gid = int.Parse(gids[index], CultureInfo.InvariantCulture);
                if (gid == 0) continue;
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
        var warp = ((string?)map.Element("properties")?.Elements("property")
            .FirstOrDefault(p => (string?)p.Attribute("name") == "Warp")?.Attribute("value") ?? "")
            .Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries);
        for (int index = 0; index + 4 < warp.Length; index += 5)
            if (int.TryParse(warp[index], out int x) && int.TryParse(warp[index + 1], out int y) &&
                x >= 0 && x < width && y >= 0 && y < height)
                overlays.Add(y * width + x);
        foreach (string key in new[] { "placement", "buildable", "diggable" }) masks[key].ExceptWith(overlays);

        var result = new JObject { ["width"] = width, ["height"] = height };
        // Adjacent indices usually share a rule. Store inclusive run pairs to
        // keep the synchronous catalog small enough for the editor bundle.
        foreach (var (key, mask) in masks)
        {
            var runs = new List<int>();
            foreach (int index in mask.Order())
                if (runs.Count > 0 && index == runs[^1] + 1) runs[^1] = index;
                else { runs.Add(index); runs.Add(index); }
            result[key] = new JArray(runs);
        }
        return result;
    }

    private static int RequiredInt(XElement element, string name) =>
        (int?)element.Attribute(name) ?? throw new InvalidDataException($"Missing farm map attribute: {name}");
}

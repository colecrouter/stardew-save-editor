using System.Buffers.Binary;
using System.Xml.Linq;
using Newtonsoft.Json.Linq;

namespace AssetDump;

internal sealed partial class CatalogGenerator
{
    private static readonly string[] AssetFiles = [
        "TileSheets/Craftables.png", "TileSheets/FreeCactuses.png", "TileSheets/furniture.png", "TileSheets/furniture_2.png",
        "TileSheets/furniture_3.png", "TileSheets/joja_furniture.png", "TileSheets/junimo_furniture.png", "TileSheets/retro_furniture.png",
        "TileSheets/wizard_furniture.png", "TileSheets/weapons.png", "TileSheets/tools.png", "TileSheets/Mannequins.png",
        "Characters/Farmer/pants.png", "Characters/Farmer/shirts.png", "Characters/Farmer/accessories.png",
        "Characters/Farmer/hairstyles.png", "Characters/Farmer/hairstyles2.png", "Characters/Farmer/hats.png",
        "Characters/Baby.png", "Characters/Baby_dark.png", "Characters/Toddler.png", "Characters/Toddler_dark.png",
        "Characters/Toddler_girl.png", "Characters/Toddler_girl_dark.png",
        "Maps/springobjects.png", "TileSheets/Objects_2.png", "LooseSprites/daybg.png", "LooseSprites/JunimoNote.png",
        "LooseSprites/font_colored.png", "LooseSprites/Cursors.png", "LooseSprites/Cursors_1_6.png", "LooseSprites/Billboard.png", "Maps/MenuTiles.png"];

    private static (int Width, int Height) PngSize(string path)
    {
        // PNG's IHDR dimensions are big-endian integers at fixed offsets. Reading
        // just the header avoids loading a graphics device during catalog generation.
        using var input = File.OpenRead(path);
        Span<byte> header = stackalloc byte[24];
        input.ReadExactly(header);
        if (!header[..8].SequenceEqual(new byte[] { 137, 80, 78, 71, 13, 10, 26, 10 }))
            throw new InvalidDataException($"Expected PNG: {path}");
        return (BinaryPrimitives.ReadInt32BigEndian(header[16..20]), BinaryPrimitives.ReadInt32BigEndian(header[20..24]));
    }

    internal static void ValidateUiAtlases(string assets)
    {
        // The UI uses fixed coordinates for these crops. Check the actual export
        // against the same dimensions used by the renderer before publication.
        using var stream = typeof(CatalogGenerator).Assembly.GetManifestResourceStream("UiAtlasSizes.json")!;
        using var reader = new StreamReader(stream);
        foreach (var entry in JObject.Parse(reader.ReadToEnd()).Properties())
        {
            var relativePath = entry.Name["assets/".Length..];
            var expected = (Width: (int)entry.Value["width"]!, Height: (int)entry.Value["height"]!);
            var actual = PngSize(Path.Combine(assets, relativePath));
            if (actual != expected)
                throw new InvalidDataException($"UI atlas {relativePath} is {actual.Width}×{actual.Height}; expected {expected.Width}×{expected.Height}. Review the editor's sprite crops.");
        }
    }

    private void CopyAssets(JObject appearance)
    {
        // Keep the editor's maintained asset selection. Unpacked source files
        // remain outside the published assets; portraits retain their editor names.
        var dimensions = new List<JArray>();
        // Boot icon sheets have their own dimensions. Palette sheets are
        // published under the same content keys used in saved shoe references.
        var bootTextures = LegacyItems(Read("Data/Boots"), "Boots")
            .SelectMany(boot => new[] { Text(boot["texture"]), Text(boot["colorTexture"]) })
            .Where(path => path.Length != 0)
            .Distinct(StringComparer.Ordinal);
        // Publish any additional hair sheets named by HairData alongside the
        // two standard sheets, using the same names as the generated crops.
        var hairTextures = ((JObject)appearance["hairFrames"]!).Properties()
            .Select(frame => Text(frame.Value["sheet"]))
            .Distinct(StringComparer.Ordinal)
            .Select(name => ("Characters/Farmer/" + name, name));
        foreach ((string path, string name) in AssetFiles.Select(path => (path, Path.GetFileName(path)))
            .Concat(hairTextures).Distinct().Concat(bootTextures.Select(path => (path, path))))
        {
            string source = Path.Combine(content, path);
            string target = Path.Combine(assets, name);
            Directory.CreateDirectory(Path.GetDirectoryName(target)!);
            File.Copy(source, target, overwrite: true);
            var size = PngSize(source);
            dimensions.Add(new JArray(name, Object(("width", size.Width), ("height", size.Height))));
        }
        Write("dimensions", dimensions.OrderBy(d => Text(d[0]), StringComparer.Create(System.Globalization.CultureInfo.GetCultureInfo("en"), false)));
        Directory.CreateDirectory(Path.Combine(assets, "portraits"));
        foreach (string villager in Villagers)
            File.Copy(Path.Combine(content, "Portraits", (villager == "Leo" ? "ParrotBoy" : villager) + ".png"), Path.Combine(assets, "portraits", villager + ".png"), overwrite: true);
        CopyFarmMaps();
        Directory.CreateDirectory(Path.Combine(assets, "buildings"));
        // Building art is exported as PNG, including fallback and variant sheets.
        foreach (string path in Directory.EnumerateFiles(Path.Combine(content, "Buildings"), "*.png"))
            File.Copy(path, Path.Combine(assets, "buildings", Path.GetFileName(path)), overwrite: true);
        ValidateUiAtlases(assets);
    }

    private static readonly string[] FarmMaps = [
        "Farm", "Farm_Fishing", "Farm_Foraging", "Farm_Mining",
        "Farm_Combat", "Farm_FourCorners", "Farm_Island", "Farm_Ranching"];

    // World sprites and the flooring swatch catalog are shared by all layouts.
    private static readonly string[] FarmArtFiles = [
        "TerrainFeatures/Flooring.png",
        "TerrainFeatures/hoeDirt.png",
        "TerrainFeatures/grass.png",
        "TerrainFeatures/tree1_spring.png",
        "TerrainFeatures/tree2_spring.png",
        "TerrainFeatures/tree3_spring.png",
        "TerrainFeatures/tree_palm.png",
        "TerrainFeatures/mushroom_tree.png",
        "TerrainFeatures/tree8_spring.png",
        "TerrainFeatures/tree_palm2.png",
        "TerrainFeatures/tree1_greenRain.png",
        "TerrainFeatures/tree2_greenRain.png",
        "TerrainFeatures/tree3_greenRain.png",
        "TerrainFeatures/mystic_tree.png",
        "TileSheets/fruitTrees.png",
        "TileSheets/bushes.png",
        "LooseSprites/Fence1.png",
        "LooseSprites/Fence2.png",
        "LooseSprites/Fence3.png",
        "LooseSprites/Fence5.png"];

    private void CopyFarmMaps()
    {
        string source = Path.Combine(content, "Maps");
        string destination = Path.Combine(assets, "farm-maps");
        Directory.CreateDirectory(destination);
        var sheets = new HashSet<string>(StringComparer.Ordinal);
        var rules = new JObject();
        // Compile the supported layouts and copy their shared sheets. Preview
        // art and placement masks come from the same base or composed TMX.
        foreach (string name in FarmMaps)
        {
            string filename = name + ".tmx";
            string mapPath = Path.Combine(source, filename);
            var map = XDocument.Load(mapPath).Root;
            if (map?.Name != "map")
                throw new InvalidDataException($"Expected a TMX map: {filename}");
            CollectMap(name, map);

            // Export the composed map and derive its masks from those same
            // layers so the viewport and commands agree on the cleared site.
            var relocated = FarmMapCatalog.RelocatedGreenhouse(name, map, source);
            if (relocated != null)
            {
                string variant = name + "_GreenhouseMoved";
                CollectMap(variant, relocated);
            }
        }
        void CollectMap(string name, XElement map)
        {
            var (mapRules, art, referencedSheets) = FarmMapCatalog.Export(map);
            rules[name] = mapRules;
            Write("farm-map-art-" + name, art);
            sheets.UnionWith(referencedSheets);
        }
        Write("farm-map-rules", rules);
        Write("floor-swatches", FloorSwatches(Read("Data/FloorsAndPaths")));
        foreach (string sheet in sheets)
            File.Copy(Path.Combine(source, sheet), Path.Combine(destination, sheet), overwrite: true);
        foreach (string path in FarmArtFiles)
            File.Copy(Path.Combine(content, path), Path.Combine(destination, Path.GetFileName(path)), overwrite: true);
    }

    internal static JObject FloorSwatches(JObject data)
    {
        var swatches = new JObject();
        foreach (var (id, value) in Entries(data))
        {
            // Only the standard flooring atlas has an editor swatch. Other
            // textures keep their named control and the viewport fallback.
            if (value is not JObject floor || Text(floor["Texture"]) != @"TerrainFeatures\Flooring" ||
                floor["Corner"] is not JObject corner)
                continue;

            // Each swatch is one 16px tile on a 256px sheet. Keep only crops
            // wholly inside the sheet and reject coordinates between pixels.
            static bool IsCropOrigin(JToken? token) =>
                token is { Type: JTokenType.Integer or JTokenType.Float } &&
                token.Value<double>() is >= 0 and <= 240 &&
                token.Value<double>() % 1 == 0;
            if (IsCropOrigin(corner["X"]) && IsCropOrigin(corner["Y"]))
                swatches[id] = Object(("x", corner["X"]!.Value<int>()), ("y", corner["Y"]!.Value<int>()));
        }
        return swatches;
    }

    internal static JObject? Point(JToken? point) => point is not JObject ? null : Object(("X", point["X"]), ("Y", point["Y"]));
    private JObject BuildingSprite(string key, JObject data)
    {
        string? texture = Text(data["Texture"]).Split(['/', '\\']).LastOrDefault();
        texture = string.IsNullOrEmpty(texture) ? null : texture + ".png";
        // A nonempty source rectangle describes only the building region, so it
        // takes precedence over the dimensions of the complete texture sheet.
        var rectangle = data["SourceRect"] as JObject;
        if (rectangle != null && Number(rectangle["Width"]) <= 0 && Number(rectangle["Height"]) <= 0) rectangle = null;
        JObject? size = rectangle == null ? null : Object(("X", rectangle["Width"]), ("Y", rectangle["Height"]));
        string path = Path.Combine(assets, "buildings", texture ?? "");
        if (size == null && texture != null && File.Exists(path))
        {
            var dimensions = PngSize(path);
            size = Object(("X", dimensions.Width), ("Y", dimensions.Height));
        }
        return Object(("name", key), ("texture", texture), ("textureSize", size), ("sourceRect", rectangle));
    }

    internal static JObject BuildingRules(string key, JObject data)
    {
        // Some buildings reserve functional tiles outside their saved rectangle.
        // Keep the passable distinction so paths can still share an approach.
        var placement = new JArray((data["AdditionalPlacementTiles"] as JArray ?? []).Select(tile =>
            Object(("area", tile["TileArea"]), ("passable", Truth(tile["OnlyNeedsToBePassable"])))));
        var result = Object(("name", key), ("footprint", data["Size"]),
            ("maxOccupants", data["MaxOccupants"]), ("hayCapacity", data["HayCapacity"]),
            ("allowsFlooringUnderneath", data["AllowsFlooringUnderneath"]?.Value<bool>() ?? true),
            ("additionalPlacementTiles", placement.Count == 0 ? null : placement));
        result.Merge(BuildingUpgrade(data));
        return result;
    }

    internal static JObject BuildingGuidance(string key, JObject data, IReadOnlyDictionary<string, string> names, Func<JToken?, JToken?> resolve)
    {
        // The reference panel can load English descriptions and costs without
        // coupling placement and upgrade validation to presentation data.
        var description = resolve(data["Description"]);
        return Object(("name", key), ("description", Truth(description) ? description : null),
            ("buildCost", Truth(data["BuildCost"]) ? data["BuildCost"] : null),
            ("buildMaterials", BuildMaterials(data["BuildMaterials"] as JArray, names)));
    }

    internal static JArray BuildMaterials(JArray? materials, IReadOnlyDictionary<string, string> names)
    {
        // The catalog presents object names, not qualified IDs. Unknown materials
        // cannot be resolved into inventory items and are omitted consistently.
        var result = new JArray();
        foreach (var material in materials ?? [])
        {
            string id = Text(material["ItemId"]);
            if (id.StartsWith("(O)")) id = id[3..];
            if (names.TryGetValue(id, out string? name))
                result.Add(Object(("item", name), ("amount", Number(material["Amount"], 1))));
        }
        return result;
    }

    internal static JObject BuildingUpgrade(JObject data)
    {
        // Door rectangles in game data reduce to tile coordinates in saves.
        // Negative coordinates and empty optional lists mean no such capability.
        JObject? Door(JToken? door) => door is JObject && Number(door["X"]) >= 0 && Number(door["Y"]) >= 0 ? Point(door) : null;
        JToken? Nonempty(JToken? list) => list is JArray array && array.Count > 0 ? array : null;
        var items = new JArray((data["IndoorItems"] as JArray ?? []).Where(i => Truth(i["ItemId"]) && i["Tile"] is JObject).Select(i =>
            Object(("id", i["Id"]?.Type is not (null or JTokenType.Null) ? i["Id"] : i["ItemId"]), ("itemId", i["ItemId"]),
                ("tile", Point(i["Tile"])), ("indestructible", Truth(i["Indestructible"]) ? true : null))));
        var moves = new JArray((data["IndoorItemMoves"] as JArray ?? []).Where(i => i["Source"] is JObject && i["Destination"] is JObject).Select(i =>
            Object(("source", Point(i["Source"])), ("destination", Point(i["Destination"])),
                ("size", i["Size"] is JObject size && (Number(size["X"]) != 1 || Number(size["Y"]) != 1) ? Point(size) : null),
                ("unlessItemId", Truth(i["UnlessItemId"]) ? i["UnlessItemId"] : null))));
        return Object(("buildingToUpgrade", Truth(data["BuildingToUpgrade"]) ? data["BuildingToUpgrade"] : null),
            ("validOccupantTypes", Nonempty(data["ValidOccupantTypes"])), ("humanDoor", Door(data["HumanDoor"])),
            ("animalDoor", Door(data["AnimalDoor"])), ("indoorItems", Nonempty(items)), ("indoorItemMoves", Nonempty(moves)),
            ("addMailOnBuild", Nonempty(data["AddMailOnBuild"])));
    }

    internal static string MapContext(string xml, IReadOnlySet<string> contexts)
    {
        // Only direct map properties apply. Tile/layer properties must never
        // accidentally change the weather assigned to the whole location.
        var map = XDocument.Parse(xml).Root;
        if (map?.Name.LocalName != "map") throw new InvalidDataException("Missing map element");
        string? context = map.Element("properties")?.Elements("property").FirstOrDefault(p => (string?)p.Attribute("name") == "LocationContext")?.Attribute("value")?.Value;
        return context != null && contexts.Contains(context) ? context : "Default";
    }

    internal static JObject LocationWeather(JObject locations, JObject contexts, Func<string, string> load)
    {
        var valid = contexts.Properties().Select(p => p.Name).ToHashSet();
        string Context(string map)
        {
            string path = map.Replace('\\', '/');
            if (!path.StartsWith("Maps/") || path.Split('/').Contains("..")) throw new InvalidDataException($"Unexpected game map path: {map}");
            return MapContext(load(path), valid);
        }
        var result = new JObject();
        foreach (var pair in Entries(locations).OrderBy(p => p.Key, StringComparer.Ordinal))
        {
            var create = pair.Value?["CreateOnLoad"] as JObject;
            if (!Truth(create?["MapPath"])) continue;
            result[pair.Key] = Object(("context", Context(Text(create!["MapPath"]))),
                ("type", create["Type"]?.Type is not (null or JTokenType.Null) ? Text(create["Type"]).Split('.').Last() : "GameLocation"));
        }
        result["Farm"] = Object(("context", Context("Maps/Farm")), ("type", "Farm"));
        return result;
    }
}

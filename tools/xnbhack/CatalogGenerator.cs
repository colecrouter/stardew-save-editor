using System.Globalization;
using System.Text.RegularExpressions;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;

namespace AssetDump;

/// <summary>Build the editor's compact catalogs from a complete vanilla unpack.</summary>
internal sealed partial class CatalogGenerator(string content, string generated, string assets)
{
    internal static readonly string[] Villagers = ["Abigail", "Alex", "Caroline", "Clint", "Demetrius", "Dwarf", "Elliott", "Emily", "Evelyn", "George", "Gus", "Haley", "Harvey", "Jas", "Jodi", "Kent", "Krobus", "Leah", "Leo", "Lewis", "Linus", "Marnie", "Maru", "Pam", "Penny", "Pierre", "Robin", "Sam", "Sandy", "Sebastian", "Shane", "Vincent", "Willy", "Wizard"];
    private readonly Dictionary<string, JObject?> strings = new();
    internal static string Text(JToken? value, string fallback = "") => value?.Type == JTokenType.Null ? fallback : value?.ToString() ?? fallback;
    internal static double Number(JToken? value, double fallback = 0) => value?.Type == JTokenType.Null || value == null ? fallback : value.Value<double>();
    internal static bool Truth(JToken? value) => value != null && value.Type != JTokenType.Null && (value.Type switch
    {
        JTokenType.Boolean => value.Value<bool>(),
        JTokenType.Integer or JTokenType.Float => value.Value<double>() != 0,
        JTokenType.String => value.ToString().Length != 0,
        _ => true
    });
    internal static JObject Object(params (string Key, object? Value)[] fields)
    {
        // A null C# value means an omitted/undefined field. An explicit JSON null
        // remains a JValue, preserving the existing catalog's source representation.
        var result = new JObject();
        foreach (var (key, value) in fields)
            if (value != null) result[key] = value is JToken token ? token.DeepClone() : JToken.FromObject(value);
        return result;
    }
    internal static IEnumerable<KeyValuePair<string, JToken?>> Entries(JObject value) => value.Properties()
        // JavaScript Object.entries enumerates integer keys before other keys.
        .OrderBy(p => uint.TryParse(p.Name, out uint n) && n != uint.MaxValue && n.ToString() == p.Name ? 0 : 1)
        .ThenBy(p => uint.TryParse(p.Name, out uint n) && n != uint.MaxValue && n.ToString() == p.Name ? n : 0)
        .Select(p => new KeyValuePair<string, JToken?>(p.Name, p.Value));
    private JObject Read(string path) => JObject.Parse(File.ReadAllText(Path.Combine(content, path + ".json")));
    private void Write(string name, object value) => File.WriteAllText(Path.Combine(generated, name + ".json"), JsonConvert.SerializeObject(value));
    internal static string? Texture(string? path) => string.IsNullOrEmpty(path) ? null : path.Replace("TileSheets", "").Replace("/", "").Replace("\\", "") + ".png";

    public void Generate(JObject appearance, Func<string, string> pluralizeEnglish)
    {
        Directory.CreateDirectory(generated);
        Directory.CreateDirectory(assets);
        // Preserve catalog order: base item families first, then derived artisan
        // variants. Names remain the editor's lookup keys, including duplicates.
        var allObjects = Transform(Read("Data/Objects"), "Object");
        var objects = allObjects.Where(o => Text(o["name"]) != "Stone" || Text(o["_key"]) == "390").ToList();
        var items = objects.Where(o => !new[] { "Dried", "Pickled", "Juice", "Jelly", "Smoked" }.Contains(Text(o["name"]))).ToList();
        items.AddRange(Transform(Read("Data/BigCraftables"), "BigCraftable"));
        items.AddRange(LegacyItems(Read("Data/Boots"), "Boots"));
        items.AddRange(Transform(Read("Data/Shirts"), "Shirt").Where(o => Text(o["name"]) != "Soft Edge Pullover"));
        items.AddRange(Transform(Read("Data/Pants"), "Pants"));
        items.AddRange(LegacyItems(Read("Data/Furniture"), "Furniture"));
        items.AddRange(LegacyItems(Read("Data/hats"), "Hat"));
        items.AddRange(Transform(Read("Data/Weapons"), "Weapon"));
        items.AddRange(Transform(Read("Data/Tools"), "Tool"));
        items.AddRange(ArtisanGoods(allObjects, objects));
        items.AddRange(Transform(Read("Data/Trinkets"), "Trinket"));
        items.AddRange(Transform(Read("Data/Mannequins"), "Mannequin"));
        ValidateEditorItemCatalog(items);
        var itemEntries = items.Select(EditorItemEntry).ToList();
        Write("iteminfo", itemEntries);
        Write("item-construction", EditorItemConstruction(items));
        WriteItemText(items, pluralizeEnglish);
        // Gift grouping depends on the completed item catalog, including base IDs.
        var giftTastes = GiftCatalog.Build(Read("Data/NPCGiftTastes"), items, Villagers);
        GiftCatalog.ValidateItemReferences(giftTastes, itemEntries);
        Write("gifttastes", giftTastes);
        // Keep recipe knowledge, progress IDs, story quests and Qi orders in
        // separate compact lookups so views need not load the inventory catalog.
        var cooking = Read("Data/CookingRecipes");
        Write("cookingrecipes", Entries(cooking).Select(p => p.Key));
        Write("cookingrecipeoutputs", new JObject(Entries(cooking).Select(p => new JProperty(p.Key, CookingOutput(p.Key, Text(p.Value))))));
        var crafting = Read("Data/CraftingRecipes");
        Write("craftingrecipes", Entries(crafting).Select(p => p.Key));
        Write("craftingrecipeoutputs", CraftingOutputs(crafting));
        // Birth naming reserves all character-data keys, including characters
        // absent from the save and those outside the social-page villager list.
        Write("character-names", Entries(Read("Data/Characters")).Select(p => p.Key).Order(StringComparer.Ordinal));
        // Completion uses collection membership flags which are intentionally
        // absent from the inventory catalog; retain them in a small dedicated lookup.
        // Collection membership also drives count writes. Keep it separate
        // from the diagnostic catalog used only by the Progress panel.
        var (collections, diagnostics) = ProgressCatalog.BuildExports(Read("Data/Objects"), Read("Data/Characters"), Read("Data/MonsterSlayerQuests"), Read("Data/Achievements"));
        Write("progress-collections", collections);
        Write("progress", diagnostics);
        var cropData = Read("Data/Crops");
        Write("achievement-requirements", ProgressCatalog.AchievementRequirements(Read("Data/Objects"), cropData));
        var seedObjects = Read("Data/Objects");
        // Save construction needs crop phases, seed art and the fields which
        // differ for trellises, paddies and colored flowers.
        Write("farm-seeds", Entries(cropData).Select(p =>
        {
            var crop = p.Value!;
            var seed = seedObjects[p.Key]!;
            return Object(
                ("id", p.Key), ("name", seed["Name"]), ("sprite", seed["SpriteIndex"]),
                ("sheet", Text(seed["Texture"]) == "TileSheets\\Objects_2" ? "objects2" : "objects"),
                ("seasons", crop["Seasons"]), ("harvest", crop["HarvestItemId"]),
                ("row", crop["SpriteIndex"]), ("phases", crop["DaysInPhase"]),
                ("raised", crop["IsRaised"]), ("paddy", crop["IsPaddyCrop"]),
                ("tints", crop["TintColors"]));
        }));
        Write("quests", Entries(Read("Data/Quests")).Select(p => ParseQuest(p.Key, Text(p.Value))).OfType<JObject>());
        var orders = Read("Data/SpecialOrders");
        Write("qiquests", SpecialOrders(orders, Read("Strings/SpecialOrderStrings")));
        WriteQuestText(orders);
        // Building dimensions come from the selected texture copies; weather
        // metadata instead joins map properties to the game's location catalog.
        Write("farmer-appearance", appearance);
        CopyAssets(appearance);
        // Pet selection uses the same staged publication as its preview sheets.
        Write("pets", PetAppearances(Read("Data/Pets"), sheet => PngSize(Path.Combine(assets, sheet))));
        var animalData = Read("Data/FarmAnimals");
        Write("farmanimals", Entries(animalData).Select(p => Object(
            // Keep the type key for commands. Resolve its DisplayName only in
            // the optional text catalog, never in the rules table.
            ("name", p.Key), ("requiredBuilding", p.Value!["RequiredBuilding"]),
            ("house", p.Value["House"]), ("canReproduce", p.Value["CanGetPregnant"]),
            ("canEatGoldenCrackers", p.Value["CanEatGoldenCrackers"]?.Type is not (null or JTokenType.Null) ? p.Value["CanEatGoldenCrackers"] : true))));
        var names = objects.ToDictionary(o => Text(o["_key"]), o => Text(o["name"]));
        var buildingData = Read("Data/Buildings");
        WriteBuildingText(buildingData, animalData);
        var buildings = Entries(buildingData).ToArray();
        // Placement and mutations share the small rules table. Keep texture
        // coordinates separate so the viewport can add art after its footprint.
        Write("buildings", buildings.Select(p => BuildingRules(p.Key, (JObject)p.Value!)));
        Write("building-sprites", buildings.Select(p => BuildingSprite(p.Key, (JObject)p.Value!)));
        Write("building-guidance", buildings.Select(p => BuildingGuidance(p.Key, (JObject)p.Value!, names, ResolveDescription)));
        var locations = Read("Data/Locations");
        WriteLocationNames(locations);
        WriteProgressText();
        Write("location-weather", LocationWeather(locations, Read("Data/LocationContexts"), path => File.ReadAllText(Path.Combine(content, path + ".tmx"))));
    }

    // These fields only seed new saved records. Existing item controls read
    // their saved values; artwork and shared gameplay rules stay in iteminfo.
    private static readonly HashSet<string> ConstructionFields = new(StringComparer.Ordinal)
    {
        "price", "edibility", "attachmentSlots", "minDamage", "maxDamage", "speed", "precision",
        "defense", "immunity", "areaOfEffect", "knockback", "critChance", "critMultiplier",
        "boundingBoxSize", "rotations"
    };

    internal static void ValidateEditorItemCatalog(IReadOnlyList<JObject> items)
    {
        // Every row crosses the runtime boundary, even if only a small sample
        // is needed by the editor tests. Variants keep their ingredient IDs
        // so the editor can reconstruct their sprite and save identity.
        var objectIds = items
            .Where(row => Text(row["_type"]) == "Object" && Text(row["unpreservedItemId"]) == "")
            .Select(row => Text(row["_key"]))
            .ToHashSet(StringComparer.Ordinal);
        foreach (var row in items)
        {
            string name = Text(row["name"]);
            if (row["name"]?.Type != JTokenType.String || row["_key"]?.Type != JTokenType.String ||
                row["_type"]?.Type != JTokenType.String || name.Length == 0 ||
                Text(row["_key"]).Length == 0 || Text(row["_type"]).Length == 0)
                throw new InvalidDataException("An editor item is missing its name, type, or ID.");
            string ingredient = Text(row["unpreservedItemId"]);
            if (ingredient.Length > 0 && !objectIds.Contains(ingredient))
                throw new InvalidDataException($"Item {name} refers to missing ingredient {ingredient}.");
        }
    }

    internal static JObject EditorItemConstruction(IEnumerable<JObject> items)
    {
        var byName = new JObject();
        foreach (var item in items)
        {
            // ItemData indexes by lookup name and takes the last entry on a
            // collision. The sparse defaults must follow that same winner.
            var name = Text(item["name"]);
            var fields = new JObject(item.Properties()
                .Where(property => ConstructionFields.Contains(property.Name))
                .Select(property => property.DeepClone()));
            if (fields.HasValues) byName[name] = fields;
            else byName.Remove(name);
        }
        return byName;
    }

    internal static JArray EditorItemEntry(JObject item)
    {
        // The editor uses the stable lookup name, including flavored
        // variants. Separate language catalogs resolve the source tokens
        // without duplicating metadata.
        var metadata = (JObject)item.DeepClone();
        metadata.Remove("displayName");
        metadata.Remove("description");
        foreach (var field in ConstructionFields) metadata.Remove(field);
        return new JArray(item["name"]!.DeepClone(), metadata);
    }

    internal static JObject EditorItemDescriptions(IEnumerable<JObject> items, Func<JToken?, JToken?> resolve)
    {
        var descriptions = new JObject();
        foreach (var item in items)
        {
            // Names can be shared by unrelated items, while flavored variants
            // can share a game ID. Join on the same three fields as the editor.
            var key = string.Join("\t", Text(item["_type"]), Text(item["_key"]), Text(item["name"]));
            var description = Text(resolve(item["description"]));
            if (description.Length == 0 || description.StartsWith("[LocalizedText ", StringComparison.Ordinal) ||
                Regex.IsMatch(description, @"\{[0-9]+\}"))
                descriptions.Remove(key);
            else
                descriptions[key] = description;
        }
        return descriptions;
    }

    private static readonly (string Source, string Target)[] ItemFields = [
        ("DisplayName", "displayName"), ("Description", "description"), ("Price", "price"), ("Type", "type"), ("Category", "category"),
        ("MenuSpriteIndex", "menuSpriteIndex"), ("UpgradeLevel", "upgradeLevel"), ("ClassName", "class"), ("Defense", "defense"),
        ("CanBeDyed", "canBeDyed"), ("IsPrismatic", "isPrismatic"), ("SalePrice", "salePrice"), ("CanBePlacedIndoors", "canBePlacedIndoors"),
        ("CanBePlacedOutdoors", "canBePlacedOutdoors"), ("IsLamp", "isLamp"), ("HasSleeves", "hasSleeves"), ("Edibility", "edibility"),
        ("MinDamage", "minDamage"), ("MaxDamage", "maxDamage"), ("Speed", "speed"), ("Knockback", "knockback"),
        ("CritChance", "critChance"), ("CritMultiplier", "critMultiplier"), ("AreaOfEffect", "areaOfEffect"), ("Precision", "precision")];

    internal static List<JObject> Transform(JObject data, string type) => Entries(data).Select(p =>
    {
        var source = (JObject)p.Value!;
        // Modern item families use named properties; older slash records below
        // deliberately keep their different field sets instead of inventing defaults.
        var item = Object(("_type", type), ("_key", p.Key), ("name", source["Name"] ?? source["ID"] ?? (JToken)p.Key));
        foreach (var (from, to) in ItemFields)
            if (source.TryGetValue(from, out var value)) item[to] = value.DeepClone();
        var texture = Texture(Text(source["Texture"]));
        if (texture != null) item["texture"] = texture;
        if ((source["SpriteIndex"] ?? source["SheetIndex"]) is { } index) item["spriteIndex"] = (source["SpriteIndex"] ?? source["SheetIndex"])!.DeepClone();
        if (source["AttachmentSlots"] is { } slots && Number(slots) != -1) item["attachmentSlots"] = slots.DeepClone();
        if (Truth(source["DefaultColor"])) item["defaultColor"] = source["DefaultColor"]!.DeepClone();
        if (Truth(source["ContextTags"])) item["tags"] = source["ContextTags"]!.DeepClone();
        return item;
    }).ToList();

    // Some appearance textures use content keys. Retain their directory structure. The
    // asset dump only publishes relative PNG paths inside the unpacked content.
    internal static string? ContentTexture(string? path)
    {
        if (string.IsNullOrWhiteSpace(path)) return null;
        var parts = path.Replace('\\', '/').Split('/');
        if (parts.Any(part => part is "" or "." or ".." || part.Contains(':'))) return null;
        return string.Join('/', parts) + ".png";
    }

    internal static IEnumerable<JObject> LegacyItems(JObject data, string type) => Entries(data).Select(p =>
    {
        var fields = Text(p.Value).Split('/');
        string Required(int i) => fields.ElementAtOrDefault(i) ?? throw new InvalidDataException($"{type} {p.Key}: missing field {i}");
        string? Optional(int i) => fields.ElementAtOrDefault(i);
        double Numeric(int i) => double.Parse(Required(i).Length == 0 ? "0" : Required(i), CultureInfo.InvariantCulture);
        var item = Object(("_type", type), ("_key", p.Key), ("name", Required(0)));
        if (type == "Boots")
        {
            item.Merge(Object(("description", Required(1)), ("defense", Numeric(3)), ("immunity", Numeric(4)),
                ("colorIndex", Numeric(5)), ("displayName", Required(6)),
                // Boots.onEquip uses the palette path; the inventory uses its own sprite override.
                ("colorTexture", ContentTexture(Optional(7))),
                ("spriteIndex", string.IsNullOrEmpty(Optional(8)) || Numeric(8) < 0 ? null : Numeric(8)),
                ("texture", ContentTexture(Optional(9)))));
        }
        else if (type == "Hat")
        {
            item.Merge(Object(("description", Required(1)), ("showRealHair", Optional(2) == "true"),
                ("hidesHair", Optional(2) == "hide" ? true : null),
                ("skipHairstyleOffset", Optional(3) == "true"), ("displayName", Required(5)),
                ("spriteIndex", string.IsNullOrEmpty(Optional(6)) ? null : Numeric(6)), ("texture", Texture(Optional(7)))));
        }
        else
        {
            JObject? Size(int i)
            {
                var dimensions = Required(i).Split(' ');
                return dimensions[0] == "-1" ? null : Object(("width", double.Parse(dimensions[0], CultureInfo.InvariantCulture)),
                    ("height", double.Parse(dimensions[1], CultureInfo.InvariantCulture)));
            }
            item.Merge(Object(("type", Required(1)), ("tilesheetSize", Size(2)), ("boundingBoxSize", Size(3)),
                ("rotations", Numeric(4)), ("price", Numeric(5)), ("placementRestriction", Required(6) == "" ? -1 : Numeric(6)),
                ("displayName", Required(7)), ("texture", Texture(Optional(9))),
                ("spriteIndex", string.IsNullOrEmpty(Optional(8)) ? null : Numeric(8)), ("offLimitsForRandomSale", Optional(10) == "true")));
        }
        return item;
    });

    private JToken? ResolveDescription(JToken? description)
    {
        if (!Text(description).StartsWith("[LocalizedText ")) return description?.DeepClone();
        return LocalizedText(Text(description), asset =>
        {
            if (!strings.TryGetValue(asset, out var table))
            {
                string file = Path.Combine(content, asset.Replace('\\', '/') + ".json");
                strings[asset] = table = File.Exists(file) ? JObject.Parse(File.ReadAllText(file)) : null;
            }
            return table;
        });
    }

    internal static JToken? LocalizedText(string? text, Func<string, JObject?> load)
    {
        if (string.IsNullOrEmpty(text)) return null;
        var match = Regex.Match(text, @"^\[LocalizedText ([^:\]]+):([^\s\]]+)((?: [^\s\]]+)*)\]$");
        if (!match.Success) return null;
        if (load(match.Groups[1].Value)?[match.Groups[2].Value] is not { } value) return null;
        var args = match.Groups[3].Value.Split(' ', StringSplitOptions.RemoveEmptyEntries);
        return new JValue(Regex.Replace(Text(value), @"\{(\d+)\}", token => args.ElementAtOrDefault(int.Parse(token.Groups[1].Value)) ?? token.Value));
    }
}

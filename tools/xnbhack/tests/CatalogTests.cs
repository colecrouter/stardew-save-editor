using System.Xml.Linq;
using AssetDump;
using Newtonsoft.Json.Linq;
using static AssetDump.CatalogGenerator;

internal static class CatalogTests
{
    public static void Run()
    {
        CheckLocalizedItemText();
        CheckLocationNames();
        CheckBuildingText();
        CheckProgressText();
        CheckQuestText();
        // These small input/output cases were captured from the original focused
        // TypeScript tests before removing that implementation. They exercise the
        // C# code directly, without requiring copyrighted game data or a display.
        var cases = JArray.Parse(File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "fixtures", "catalog.json")));
        foreach (var test in cases)
        {
            var args = (JArray)test["args"]!;
            JToken? actual = null;
            Exception? failure = null;
            try
            {
                object? result = Text(test["op"]) switch
                {
                    "editorItemConstruction" => EditorItemConstruction(((JArray)args[0]).OfType<JObject>()),
                    "editorItemDescriptions" => EditorItemDescriptions(((JArray)args[0]).OfType<JObject>(), value => value),
                    "validateEditorItemCatalog" => ValidateItemCatalog(args),
                    "editorItemEntry" => EditorItemEntry((JObject)args[0]),
                    "floorSwatches" => FloorSwatches((JObject)args[0]),
                    "legacyItems" => LegacyItems((JObject)args[0], Text(args[1])),
                    "petAppearances" => PetAppearances((JObject)args[0], _ =>
                        args.Count > 1 ? (args[1].Value<int>("width"), args[1].Value<int>("height")) : (1024, 1024)),
                    "progressExports" => ProgressExports(args),
                    "progress" => ProgressCatalog.Build((JObject)args[0], (JObject)args[1], (JObject)args[2], (JObject)args[3]),
                    "achievementRequirements" => ProgressCatalog.AchievementRequirements((JObject)args[0], (JObject)args[1]),
                    "buildingRules" => BuildingRules("Sample building", (JObject)args[0]),
                    "getBuildingUpgradeData" => BuildingUpgrade((JObject)args[0]),
                    "buildingGuidance" => BuildingGuidance("Sample shed", (JObject)args[0], new Dictionary<string, string> { ["388"] = "Wood" }, _ => "Sample description."),
                    "getBuildMaterials" => BuildMaterials(args[0] as JArray, ((JObject)args[1]).Properties().ToDictionary(p => p.Name, p => Text(p.Value))),
                    "qiOrders" => SpecialOrders((JObject)args[0], (JObject)args[1]).ToList(),
                    "parseQuest" => ParseQuest(Text(args[0]), Text(args[1])),
                    "getQuests" => Entries((JObject)args[0]).Select(p => ParseQuest(p.Key, Text(p.Value))).OfType<JObject>(),
                    "craftingOutputs" => CraftingOutputs((JObject)args[0]),
                    "getCookingRecipeOutput" => CookingOutput(Text(args[0]), Text(args[1])),
                    "parseRequiredCount" => RequiredCount(Text(args[0])),
                    "localized" => LocalizedText(args[0].Type == JTokenType.Null ? null : Text(args[0]), key => args[1][key] as JObject),
                    "objective" => ObjectiveResolver(Text(args[0]), args[1] as JArray, (JObject)args[2])(Text(args[3])),
                    "objectiveFactory" => ValidateFactory(args),
                    "mapWeatherContext" => MapContext(Text(args[0]), ((JArray)args[1]).Select(t => Text(t)).ToHashSet()),
                    "weather" => LocationWeather((JObject)args[0], new JObject(((JArray)args[1]).Select(t => new JProperty(Text(t), new JObject()))), key => Text(args[2][key])),
                    "giftTaste" => GiftCatalog.Evaluate((JObject)args[0], Text(args[1]), (JObject)args[2]),
                    "gifts" => Gifts(args),
                    "farmMapRules" => FarmMapCatalog.Export(XElement.Parse(Text(args[0]))).Rules,
                    "farmMapArt" => FarmMapCatalog.Export(XElement.Parse(Text(args[0]))).Art,
                    "giftReferences" => ValidateGiftReferences(args),
                    _ => throw new InvalidOperationException($"Unknown test {test["op"]}")
                };
                actual = result == null ? JValue.CreateNull() : JToken.FromObject(result);
            }
            catch (Exception error) { failure = error; }
            if (test["error"] is { } expectedError)
            {
                if (failure?.Message != Text(expectedError))
                    throw new Exception($"{test["name"]}: expected error {expectedError}, got {failure}");
            }
            else if (failure != null || !Equal(test["expected"], actual))
                throw new Exception($"{test["name"]} ({test["op"]}): expected {test["expected"]}, got {actual}. {failure}");
        }
        Console.WriteLine($"Passed: {cases.Count} catalog regression cases");
    }

    private static void CheckLocalizedItemText()
    {
        // A flavored row contains the ingredient token and the product description.
        // Give the ingredient its own grammar so a generic or untranslated name fails.
        var root = Directory.CreateTempSubdirectory("item-text-");
        try
        {
            var strings = root.CreateSubdirectory("Strings");
            File.WriteAllText(Path.Combine(strings.FullName, "Objects.json"),
                """{"Fruit":"Apple","Wine_Flavored_Name":"{0} wine","Drink":"Made with {1}."}""");
            File.WriteAllText(Path.Combine(strings.FullName, "Objects.fr-FR.json"),
                """{"Fruit":"Abricot","Wine_Flavored_Name":"Vin de {1}","Wine_Flavored_(O)8_Name":"Vin d’{1}","Drink":"Avec {1}."}""");
            // A third installed language must produce both item files without
            // an editor registration or a new branch in the exporter.
            File.WriteAllText(Path.Combine(strings.FullName, "Objects.de-DE.json"),
                """{"Fruit":"Apfel","Wine_Flavored_Name":"{0}wein","Drink":"Mit {0}."}""");
            var wine = Object(("_type", "Object"), ("_key", "348"), ("name", "Example wine"),
                ("unpreservedItemId", "8"), ("displayName", @"[LocalizedText Strings\Objects:Fruit]"),
                ("description", @"[LocalizedText Strings\Objects:Drink]"));
            new CatalogGenerator(root.FullName, root.FullName, root.FullName).WriteItemText([wine], word => word);
            string Lookup(string file) => Text(JObject.Parse(File.ReadAllText(Path.Combine(root.FullName, file + ".json")))["Object\t348\tExample wine"]);
            if (Lookup("item-names-en") != "Apple wine" || Lookup("item-names-fr") != "Vin d’abricot"
                || Lookup("item-names-de") != "Apfelwein" || Lookup("item-descriptions-de") != "Mit Apfel."
                || Lookup("item-descriptions-fr") != "Avec abricot." || Lookup("item-descriptions-en") != "Made with apple.")
                throw new Exception("Localized artisan text must retain the same lookup identity in each language.");
        }
        finally { root.Delete(true); }
    }

    private static void CheckQuestText()
    {
        var root = Directory.CreateTempSubdirectory("quest-text-");
        try
        {
            var strings = root.CreateSubdirectory("Strings");
            var data = root.CreateSubdirectory("Data");
            File.WriteAllText(Path.Combine(strings.FullName, "StringsFromCSFiles.fr-FR.json"), "{}");
            File.WriteAllText(Path.Combine(data.FullName, "Quests.fr-FR.json"),
                """{"1":"Basic/Titre/Récit/But/condition/-1/20/Prime/false","2":"Incomplete"}""");
            File.WriteAllText(Path.Combine(strings.FullName, "SpecialOrderStrings.fr-FR.json"),
                """{"Name":"Défi","Detail":"Texte","Task":"Livrer [Item]","Item":"du bois"}""");
            // A missing token affects only its own order. The remaining order
            // keeps its key and resolves nested text in objective order.
            var orders = JObject.Parse("""
                {"A":{"OrderType":"Qi","Name":"[Name]","Text":"[Detail]","Objectives":[{"Text":"[Task]"}]},
                 "B":{"OrderType":"Qi","Name":"[Missing]","Text":"[Detail]","Objectives":[]}}
                """);
            new CatalogGenerator(root.FullName, root.FullName, root.FullName).WriteQuestText(orders);
            JObject Read(string key) => JObject.Parse(File.ReadAllText(Path.Combine(root.FullName, key + "-text-fr.json")));
            if (!JToken.DeepEquals(Read("quest"), JObject.Parse(
                    """{"1":{"title":"Titre","description":"Récit","objective":"But","rewardDescription":"Prime"}}""")) ||
                !JToken.DeepEquals(Read("qi"), JObject.Parse(
                    """{"A":{"name":"Défi","description":"Texte","objectives":["Livrer du bois"]}}""")))
                throw new Exception("Quest translations must contain only resolved display fields under the original keys.");
        }
        finally { root.Delete(true); }
    }

    private static void CheckProgressText()
    {
        var root = Directory.CreateTempSubdirectory("progress-text-");
        try
        {
            // A partial installation should still yield both kinds of bundle
            // title and leave malformed records to the English fallback.
            var strings = root.CreateSubdirectory("Strings");
            var data = root.CreateSubdirectory("Data");
            File.WriteAllText(Path.Combine(strings.FullName, "StringsFromCSFiles.fr-FR.json"), "{}");
            File.WriteAllText(Path.Combine(strings.FullName, "BundleNames.fr-FR.json"),
                """{"Rare":"Rarement"}""");
            File.WriteAllText(Path.Combine(data.FullName, "Bundles.fr-FR.json"),
                """{"Room/0":"Spring//////Printemps","Room/1":"Unknown///"}""");
            File.WriteAllText(Path.Combine(data.FullName, "Achievements.fr-FR.json"),
                """{"5":"Titre (10)^Description^false","6":"Incomplete"}""");
            new CatalogGenerator(root.FullName, root.FullName, root.FullName).WriteProgressText();
            JObject Read(string key) => JObject.Parse(File.ReadAllText(Path.Combine(root.FullName, key + "-fr.json")));
            if (!JToken.DeepEquals(Read("achievement-text"), Object(("5", Object(("name", "Titre"), ("description", "Description"))))) ||
                !JToken.DeepEquals(Read("bundle-names"), Object(("Spring", "Printemps"), ("Rare", "Rarement"))))
                throw new Exception("Progress text must preserve game keys and omit incomplete translations.");
        }
        finally { root.Delete(true); }
    }

    private static void CheckBuildingText()
    {
        var root = Directory.CreateTempSubdirectory("building-text-");
        try
        {
            var strings = root.CreateSubdirectory("Strings");
            File.WriteAllText(Path.Combine(strings.FullName, "StringsFromCSFiles.fr-FR.json"), "{}");
            File.WriteAllText(Path.Combine(strings.FullName, "Buildings.fr-FR.json"),
                """{"Name":"Grange","Detail":"Capacité : {0}","Cow":"Vache blanche"}""");
            // Missing labels and unbound parameters fall back independently.
            var buildings = Object(
                ("Barn", Object(("Name", @"[LocalizedText Strings\Buildings:Name]"),
                    ("Description", @"[LocalizedText Strings\Buildings:Detail 4]"))),
                ("Custom", Object(("Name", @"[LocalizedText Strings\Buildings:Missing]"),
                    ("Description", @"[LocalizedText Strings\Buildings:Detail]"))));
            var animals = Object(("White Cow", Object(("DisplayName", @"[LocalizedText Strings\Buildings:Cow]"))));
            new CatalogGenerator(root.FullName, root.FullName, root.FullName).WriteBuildingText(buildings, animals);
            var actual = JObject.Parse(File.ReadAllText(Path.Combine(root.FullName, "building-text-fr.json")));
            var expected = Object(("buildings", Object(("Barn", "Grange"))),
                ("descriptions", Object(("Barn", "Capacité : 4"))), ("animals", Object(("White Cow", "Vache blanche"))));
            if (!JToken.DeepEquals(actual, expected))
                throw new Exception("Building text must preserve type keys and omit unresolved tokens.");
        }
        finally { root.Delete(true); }
    }

    private static void CheckLocationNames()
    {
        // Test language discovery with no item tables. Missing text must stay
        // absent in French so a caller can choose its own fallback.
        var root = Directory.CreateTempSubdirectory("location-names-");
        try
        {
            var strings = root.CreateSubdirectory("Strings");
            File.WriteAllText(Path.Combine(strings.FullName, "StringsFromCSFiles.json"),
                """{"Town":"Town","Shop":"Shop","Name":"{0} Farm"}""");
            File.WriteAllText(Path.Combine(strings.FullName, "StringsFromCSFiles.fr-FR.json"),
                """{"Town":"Ville ","Name":"Ferme {0}"}""");
            File.WriteAllText(Path.Combine(strings.FullName, "WorldMap.fr-FR.json"),
                """{"GingerIsland_East_JungleHut":"Hutte"}""");
            var locations = Object(
                ("Town", Object(("DisplayName", @"[LocalizedText Strings\StringsFromCSFiles:Town]"))),
                ("SeedShop", Object(("DisplayName", @"[LocalizedText Strings\StringsFromCSFiles:Shop]"))),
                ("Farm_Standard", Object(("DisplayName", @"[LocalizedText Strings\StringsFromCSFiles:Name]"))),
                ("FarmHouse", new JObject()));
            new CatalogGenerator(root.FullName, root.FullName, root.FullName).WriteLocationNames(locations);
            JObject ReadNames(string language) =>
                JObject.Parse(File.ReadAllText(Path.Combine(root.FullName, $"location-names-{language}.json")));
            if (!JToken.DeepEquals(ReadNames("en"), Object(("Town", "Town"), ("SeedShop", "Shop"))) ||
                !JToken.DeepEquals(ReadNames("fr"), Object(("Town", "Ville"), ("IslandHut", "Hutte"))))
                throw new Exception("Location labels must keep vanilla IDs and omit unresolved or dynamic text.");
        }
        finally { root.Delete(true); }
    }

    private static bool ValidateItemCatalog(JArray args)
    {
        ValidateEditorItemCatalog(((JArray)args[0]).OfType<JObject>().ToArray());
        return true;
    }

    private static JObject ProgressExports(JArray args)
    {
        var (collections, diagnostics) = ProgressCatalog.BuildExports((JObject)args[0], (JObject)args[1], (JObject)args[2], (JObject)args[3]);
        return Object(("collections", collections), ("diagnostics", diagnostics));
    }

    private static object? ValidateFactory(JArray args)
    {
        ObjectiveResolver(Text(args[0]), args[1] as JArray, (JObject)args[2]);
        return null;
    }
    private static object? ValidateGiftReferences(JArray args)
    {
        GiftCatalog.ValidateItemReferences((JObject)args[0], ((JArray)args[1]).OfType<JArray>());
        return null;
    }

    private static JObject Gifts(JArray args)
    {
        string[] unmatched = [];
        var villagers = GiftCatalog.Build((JObject)args[0], ((JArray)args[1]).Cast<JObject>().ToList(), ((JArray)args[2]).Select(t => Text(t)), values => unmatched = values);
        return Object(("villagers", villagers), ("unmatched", unmatched));
    }
    internal static bool Equal(JToken? a, JToken? b)
    {
        if (a is JObject left && b is JObject right)
            return left.Count == right.Count && left.Properties().All(p => right.ContainsKey(p.Name) && Equal(p.Value, right[p.Name]));
        if (a is JArray xs && b is JArray ys) return xs.Count == ys.Count && xs.Zip(ys).All(pair => Equal(pair.First, pair.Second));
        if (a?.Type is JTokenType.Integer or JTokenType.Float && b?.Type is JTokenType.Integer or JTokenType.Float)
            return a.Value<double>() == b.Value<double>();
        return JToken.DeepEquals(a, b);
    }
}

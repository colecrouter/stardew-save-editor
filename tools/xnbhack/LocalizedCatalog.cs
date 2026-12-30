using System.Text.RegularExpressions;
using Newtonsoft.Json.Linq;

namespace AssetDump;

internal sealed partial class CatalogGenerator
{
    // English tables have no suffix. Discover each catalog's available languages
    // from its primary string table, leaving regional file names in the extractor.
    private IEnumerable<(string Language, Func<string, JObject?> Load)> LanguageTables(string primary)
    {
        yield return ("en", Reader(""));
        foreach (var path in Directory.EnumerateFiles(Path.Combine(content, "Strings"), primary + ".*.json"))
        {
            var tag = Path.GetFileNameWithoutExtension(path)[(primary.Length + 1)..];
            if (Regex.IsMatch(tag, "^[a-z]{2}-[A-Z]{2}$"))
                yield return (tag.Split('-')[0], Reader("." + tag));
        }

        // Cache only within this language. The editor falls back per key when
        // an asset or translation is missing, including with older exports.
        Func<string, JObject?> Reader(string suffix)
        {
            var tables = new Dictionary<string, JObject?>();
            return asset =>
            {
                if (!tables.TryGetValue(asset, out var table))
                {
                    var file = Path.Combine(content, asset.Replace('\\', '/') + suffix + ".json");
                    tables[asset] = table = File.Exists(file) ? JObject.Parse(File.ReadAllText(file)) : null;
                }
                return table;
            };
        }
    }

    internal void WriteLocationNames(JObject locations)
    {
        foreach (var (language, load) in LanguageTables("StringsFromCSFiles"))
        {
            var names = new JObject();
            // Only export resolved text. Farm layouts embed a live farm name
            // and many locations have no DisplayName at all.
            foreach (var (id, data) in Entries(locations))
                Add(id, LocalizedText(Text(data?["DisplayName"]), load));

            // Some vanilla locations have standalone labels on other screens.
            // Prefer a location's own name if a future game version adds one.
            Add("Farm", load("Strings/UI")?["ParrotPlatform_Farm"]);
            Add("Cabin", load("Strings/Buildings")?["Cabin_Name"]);
            Add("Greenhouse", load("Strings/Buildings")?["Greenhouse_Name"]);
            var map = load("Strings/WorldMap");
            Add("IslandHut", map?["GingerIsland_East_JungleHut"]);
            Add("IslandFieldOffice", map?["GingerIsland_North_FieldOffice"]);
            Add("BoatTunnel", map?["GingerIsland_South_Dock"]);
            Add("IslandSouthEastCave", map?["GingerIsland_SouthEast_PirateCove"]);
            Add("IslandFarmHouse", map?["GingerIsland_West_House"]);
            Add("QiNutRoom", map?["GingerIsland_West_QiWalnutRoom"]);
            Write("location-names-" + language, names);

            void Add(string id, JToken? token)
            {
                // Trim stray whitespace in the installed tables, and never
                // expose unresolved game tokens or formatting placeholders.
                var name = Text(token).Trim();
                if (name.Length > 0 && !Regex.IsMatch(name, @"\{|\[") && !names.ContainsKey(id))
                    names[id] = name;
            }
        }
    }
}

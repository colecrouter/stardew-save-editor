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

    internal void WriteProgressText()
    {
        foreach (var (language, load) in LanguageTables("StringsFromCSFiles"))
        {
            // The base catalogs already contain English. Translated tables
            // supply display text only, never visibility or completion rules.
            if (language == "en") continue;
            var awards = new JObject();
            foreach (var entry in (load("Data/Achievements") ?? new JObject()).Properties())
            {
                // Match the base catalog's handling of parenthesized thresholds.
                var fields = entry.Value.ToString().Split('^');
                var name = fields[0].Split(" (")[0].Trim();
                if (fields.Length < 2 || name.Length == 0 || string.IsNullOrWhiteSpace(fields[1])) continue;
                awards[entry.Name] = new JObject { ["name"] = name, ["description"] = fields[1].Trim() };
            }
            Write("achievement-text-" + language, awards);

            // Standard bundles store their internal key first and localized
            // title seventh. Remixed bundles have a separate keyed string table.
            var names = new JObject();
            foreach (var entry in (load("Data/Bundles") ?? new JObject()).Properties())
            {
                var fields = entry.Value.ToString().Split('/');
                if (fields.Length >= 7 && fields[0].Length > 0 && !string.IsNullOrWhiteSpace(fields[6]))
                    names[fields[0]] = fields[6].Trim();
            }
            foreach (var entry in (load("Strings/BundleNames") ?? new JObject()).Properties())
                if (!string.IsNullOrWhiteSpace(entry.Value.ToString()))
                    names[entry.Name] = entry.Value.ToString().Trim();
            Write("bundle-names-" + language, names);
        }
    }

    internal void WriteBuildingText(JObject buildings, JObject animals)
    {
        foreach (var (language, load) in LanguageTables("StringsFromCSFiles"))
        {
            if (language == "en") continue;
            // Names and guidance can be missing independently. Resolve only
            // localized tokens and leave unsupported text to the UI fallback.
            JObject Labels(JObject definitions, string field)
            {
                var labels = new JObject();
                foreach (var entry in Entries(definitions))
                {
                    var value = Text(LocalizedText(Text(entry.Value?[field]), load)).Trim();
                    if (value.Length > 0 && !value.Contains('{') && !value.Contains('['))
                        labels[entry.Key] = value;
                }
                return labels;
            }
            Write("building-text-" + language, new JObject
            {
                ["buildings"] = Labels(buildings, "Name"),
                ["descriptions"] = Labels(buildings, "Description"),
                ["animals"] = Labels(animals, "DisplayName")
            });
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

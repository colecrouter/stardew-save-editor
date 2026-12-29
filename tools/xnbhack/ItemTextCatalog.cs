using System.Text.RegularExpressions;
using Newtonsoft.Json.Linq;

namespace AssetDump;

internal sealed partial class CatalogGenerator
{
    internal void WriteItemText(List<JObject> items, Func<string, string> pluralizeEnglish)
    {
        // English is the unsuffixed game asset. Discover regional suffixes from
        // the installed tables so the browser never needs game-specific tags.
        WriteLanguage("", "en");
        foreach (var path in Directory.EnumerateFiles(Path.Combine(content, "Strings"), "Objects.*.json"))
        {
            var tag = Path.GetFileNameWithoutExtension(path)["Objects.".Length..];
            var language = tag.Split('-')[0];
            if (!Regex.IsMatch(tag, "^[a-z]{2}-[A-Z]{2}$")) continue;
            WriteLanguage("." + tag, language);
        }

        void WriteLanguage(string suffix, string language)
        {
            // Cache each table only for this language. Missing entries stay
            // absent so the editor can fall back to English per field.
            var tables = new Dictionary<string, JObject?>();
            JObject? Table(string asset)
            {
                if (!tables.TryGetValue(asset, out var table))
                {
                    var file = Path.Combine(content, asset.Replace('\\', '/') + suffix + ".json");
                    tables[asset] = table = File.Exists(file) ? JObject.Parse(File.ReadAllText(file)) : null;
                }
                return table;
            }
            string Resolve(JToken? value) => Text(value).StartsWith("[LocalizedText ", StringComparison.Ordinal)
                ? Text(LocalizedText(Text(value), Table)) : Text(value);

            var names = new JObject();
            var resolved = new List<JObject>();
            foreach (var item in items)
            {
                var type = Text(item["_type"]);
                var id = Text(item["_key"]);
                var key = string.Join("\t", type, id, Text(item["name"]));
                var name = Resolve(item["displayName"]);
                var description = Resolve(item["description"]);

                // These two legacy families embed the translated text in slash records.
                if (type is "Boots" or "Hat")
                {
                    var fields = Text(Table(type == "Boots" ? "Data/Boots" : "Data/hats")?[id]).Split('/');
                    name = fields.ElementAtOrDefault(type == "Boots" ? 6 : 5) ?? "";
                    description = fields.ElementAtOrDefault(1) ?? "";
                }
                if (item["unpreservedItemId"] is { } ingredient)
                {
                    // Artisan rows inherit the ingredient display token. The game
                    // prefers ingredient-specific grammar before the generic format.
                    var family = id switch
                    {
                        "348" => "Wine", "344" => "Jelly", "342" => "Pickles", "350" => "Juice",
                        "DriedMushrooms" => "DriedFruit", _ => id
                    };
                    var objects = Table("Strings/Objects");
                    var specific = objects?[$"{family}_Flavored_(O){ingredient}_Name"];
                    var format = Text(specific ?? objects?[$"{family}_Flavored_Name"]);
                    if (name.Length == 0) continue;
                    var lower = name.ToLowerInvariant();
                    description = description.Replace("{0}", name).Replace("{1}", lower);
                    name = format.Replace("{0}", name).Replace("{1}", lower);
                    // The game pluralizes only the generic English dried product.
                    if (language == "en" && family == "DriedFruit" && specific == null && name.Length > 0)
                        name = pluralizeEnglish(name);
                }
                // Instance-specific placeholders need live stats or bait targets.
                if (Usable(name)) names[key] = name;
                // Reuse the catalog's identity and placeholder checks for descriptions.
                resolved.Add(Object(("_type", type), ("_key", id), ("name", item["name"]), ("description", description)));
            }
            Write("item-names-" + language, names);
            Write(language == "en" ? "item-descriptions" : "item-descriptions-" + language, EditorItemDescriptions(resolved, value => value));
        }
        static bool Usable(string value) => !string.IsNullOrWhiteSpace(value)
            && !Regex.IsMatch(value, @"\{\d+\}|\[LocalizedText ");
    }
}

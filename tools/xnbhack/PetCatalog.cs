using Newtonsoft.Json.Linq;

namespace AssetDump;

internal sealed partial class CatalogGenerator
{
    internal static JArray PetAppearances(JObject source, Func<string, (int Width, int Height)> sheetSize)
    {
        // Breed IDs are opaque strings, not positions. Include every appearance
        // independently of starter/adoption eligibility, including both turtles.
        var result = new JArray();
        foreach (string type in new[] { "Cat", "Dog", "Turtle" })
        {
            if (source[type]?["Breeds"] is not JArray breeds || breeds.Count == 0)
                throw new InvalidDataException($"Missing breeds for {type}.");
            var seen = new HashSet<string>(StringComparer.Ordinal);
            foreach (var breed in breeds)
            {
                if (breed is not JObject || breed["Id"]?.Type != JTokenType.String ||
                    string.IsNullOrEmpty(Text(breed["Id"])) || !seen.Add(Text(breed["Id"])))
                    throw new InvalidDataException($"Invalid or duplicate {type} breed ID.");
                // Reject changed sheet layouts rather than publishing broken previews.
                var rect = breed["IconSourceRect"] as JObject;
                bool Coordinate(JToken? value) => value?.Type == JTokenType.Integer &&
                    value.Value<double>() >= 0 && value.Value<double>() <= 9007199254740991;
                if (rect == null || Number(rect["Width"]) != 16 || Number(rect["Height"]) != 16 ||
                    !Coordinate(rect["X"]) || !Coordinate(rect["Y"]))
                    throw new InvalidDataException($"Unsupported icon rectangle for {type}/{breed["Id"]}.");
                string sheet = Text(breed["IconTexture"]);
                if (sheet != @"LooseSprites\Cursors" && sheet != @"LooseSprites\Cursors_1_6")
                    throw new InvalidDataException($"Unsupported icon sheet for {type}/{breed["Id"]}.");
                string asset = sheet[@"LooseSprites\".Length..] + ".png";
                // Check the crop against the actual copied texture before the
                // staging workspace can publish either the catalog or its art.
                var (width, height) = sheetSize(asset);
                if (rect["X"]!.Value<double>() + 16 > width || rect["Y"]!.Value<double>() + 16 > height)
                    throw new InvalidDataException($"Pet icon lies outside {asset} for {type}/{breed["Id"]}.");
                result.Add(Object(("petType", type), ("breedId", breed["Id"]),
                    ("icon", Object(("sheet", "/assets/" + asset), ("x", rect["X"]), ("y", rect["Y"])))));
            }
        }
        return result;
    }
}

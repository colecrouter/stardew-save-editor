using Microsoft.Xna.Framework;
using Microsoft.Xna.Framework.Graphics;
using Newtonsoft.Json.Linq;
using StardewValley;
using StardewValley.Objects;

namespace AssetDump;

/// <summary>Capture the standing renderer's data while XnbHack's temporary game is alive.</summary>
internal static class FarmerAppearanceProbe
{
    public static JObject Read()
    {
        // A new farmer gives the probe independent equipment and appearance fields.
        // The game APIs already know which styles and accessory IDs the picker accepts.
        var farmer = new Farmer();
        var renderer = farmer.FarmerRenderer;
        var accessories = FarmerRenderer.accessoriesTexture;
        int accessoryColumns = accessories.Width / 16;
        int capacity = accessoryColumns * (accessories.Height / 32);
        var accessoryFrames = new JArray();
        bool sawPickerEnd = false;
        for (int id = 0; id < capacity; id++)
        {
            farmer.changeAccessory(id);
            bool selectable = farmer.accessory.Value == id;
            if (selectable && sawPickerEnd)
                throw new InvalidDataException("The accessory picker has gaps the editor cannot represent.");
            sawPickerEnd |= !selectable;
            accessoryFrames.Add(CatalogGenerator.Object(
                ("x", id % accessoryColumns * 16), ("y", id / accessoryColumns * 32),
                ("selectable", selectable),
                ("hairTint", renderer.isAccessoryFacialHair(id)),
                ("underHair", renderer.drawAccessoryBelowHair(id))));
        }
        // A wrap at the atlas boundary proves the picker has no further tile.
        farmer.changeAccessory(capacity);
        if (capacity == 0 || farmer.accessory.Value != -1)
            throw new InvalidDataException("The accessory picker exceeds the standing atlas.");

        // Keep the selectable order separate from frame IDs. Negative HairData
        // IDs are valid crop targets for covered hair but never picker positions.
        var hairIds = Farmer.GetAllHairstyleIndices();
        var hairData = Farmer.GetHairStyleMetadataFile();
        var hairFrames = new JObject();
        int hairWidth = FarmerRenderer.hairStylesTexture.Width;
        foreach (int id in hairIds.Concat(hairData.Keys).Distinct().Order())
        {
            var metadata = Farmer.GetHairStyleMetadata(id);
            string sheet = "hairstyles.png";
            int x = id * 16 % hairWidth;
            int y = id * 16 / hairWidth * 96;
            if (hairData.TryGetValue(id, out var record))
            {
                if (metadata == null)
                    throw new InvalidDataException($"Could not load HairData frame {id}.");
                // Use the Content key for publication. Metadata supplies the
                // coordinates after the game has resolved the referenced texture.
                sheet = CatalogGenerator.ContentTexture(record.Split('/')[0])
                    ?? throw new InvalidDataException($"Invalid texture for HairData frame {id}.");
                x = metadata.tileX * 16;
                y = metadata.tileY * 16;
            }
            hairFrames[id.ToString(System.Globalization.CultureInfo.InvariantCulture)] =
                CatalogGenerator.Object(("sheet", sheet), ("x", x), ("y", y));
        }

        // Probe the legacy rules through getHair, then follow the same one-step
        // HairData substitution that drawHairAndAccesories applies to covered styles.
        var coveredHair = new JArray();
        farmer.hat.Value = new Hat();
        farmer.hat.Value.hairDrawType.Value = (int)Hat.HairDrawType.DrawObscuredHair;
        foreach (int id in hairIds)
        {
            farmer.hair.Value = id;
            int covered = farmer.getHair();
            int replacement = Farmer.GetHairStyleMetadata(covered)?.coveredIndex ?? -1;
            coveredHair.Add(replacement == -1 ? covered : replacement);
        }
        farmer.hat.Value = null;

        // The renderer resolves these frames for a farmer with empty clothes slots.
        farmer.changePantStyle("-1");
        farmer.changeShirt("-1");
        farmer.Gender = Gender.Male;
        farmer.GetDisplayPants(out _, out int pants);
        farmer.GetDisplayShirt(out _, out int maleShirt);
        farmer.Gender = Gender.Female;
        farmer.GetDisplayShirt(out _, out int femaleShirt);

        return CatalogGenerator.Object(
            ("accessories", accessoryFrames), ("hairIds", hairIds),
            ("hairFrames", hairFrames), ("coveredHair", coveredHair),
            ("hatOffsets", FarmerRenderer.hairstyleHatOffset),
            ("underwear", CatalogGenerator.Object(("pants", pants), ("maleShirt", maleShirt), ("femaleShirt", femaleShirt))),
            ("skinColors", Palette("skinColors", 3)), ("shoeColors", Palette("shoeColors", 4)));
    }

    private static JArray Palette(string name, int columns)
    {
        // Read the same texture as FarmerRenderer. Store RGBA in the texture's
        // darkest-to-lightest order so the consumer can map to the split masks.
        var texture = Game1.content.Load<Texture2D>($"Characters\\Farmer\\{name}");
        if (texture.Width != columns || texture.Height == 0)
            throw new InvalidDataException($"Unexpected layout for {name}.");
        var pixels = new Color[texture.Width * texture.Height];
        texture.GetData(pixels);
        return new JArray(pixels.Chunk(columns).Select(row =>
            new JArray(row.Select(pixel => new JArray(pixel.R, pixel.G, pixel.B, pixel.A)))));
    }
}

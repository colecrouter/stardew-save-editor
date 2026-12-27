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

    internal static void ExportStandingSprites(string assets)
    {
        Directory.CreateDirectory(assets);
        Export("farmer_base", "male");
        Export("farmer_girl_base", "female");

        void Export(string textureName, string gender)
        {
            // FarmerRenderer uses frame zero for the front-facing body and arm
            // offset six for the resting arms. Read colors from its swatch row
            // so the renderer and export agree on which pixels receive a tint.
            const int width = 16, height = 32, armX = 6 * width;
            var texture = Game1.content.Load<Texture2D>($"Characters/Farmer/{textureName}");
            if (texture.Width < 278 || texture.Height < height)
                throw new InvalidDataException($"Unexpected standing sprite layout for {textureName}.");
            var source = new Color[texture.Width * texture.Height];
            texture.GetData(source);

            // The CSS layers use light-to-dark frames for skin and footwear.
            // Keep sleeves in the same tint frames as the standing preview.
            Write("", 3, (pixel, frame) => pixel == source[262 - frame]);
            Write("_arms", 3, (pixel, frame) =>
                pixel == source[262 - frame] ||
                (frame == 2 && pixel == source[256]) ||
                (frame == 1 && (pixel == source[257] || pixel == source[258])), armX);
            Write("_boots", 4, (pixel, frame) => pixel == source[271 - frame]);
            // Keep the iris separate from the whites and outlines so the saved
            // eye color can tint only the iris. Skin and shoes have their own layers.
            Write("_other", 2, (pixel, frame) => frame == 1
                ? pixel == source[276] || pixel == source[277]
                : !source.AsSpan(260, 3).Contains(pixel)
                    && !source.AsSpan(268, 4).Contains(pixel)
                    && pixel != source[276] && pixel != source[277]);

            void Write(string suffix, int frames, Func<Color, int, bool> includes, int sourceX = 0)
            {
                var pixels = new Color[width * frames * height];
                for (int y = 0; y < height; y++)
                    for (int x = 0; x < width; x++)
                    {
                        var pixel = source[y * texture.Width + sourceX + x];
                        if (pixel.A == 0) continue;
                        for (int frame = 0; frame < frames; frame++)
                            if (includes(pixel, frame))
                                pixels[y * width * frames + frame * width + x] = pixel;
                    }

                // The game owns the graphics device until the unpack hook returns.
                using var sheet = new Texture2D(texture.GraphicsDevice, width * frames, height);
                sheet.SetData(pixels);
                using var output = File.Create(Path.Combine(assets, $"{gender}_farmer{suffix}.png"));
                sheet.SaveAsPng(output, sheet.Width, sheet.Height);
            }
        }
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

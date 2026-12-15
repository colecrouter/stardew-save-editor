namespace AssetDump;

/// <summary>Keep unpacking isolated until the editor resources are ready to publish.</summary>
internal sealed class ContentWorkspace : IDisposable
{
    public string WorkingDirectory { get; }
    public string OutputDirectory => Path.Combine(WorkingDirectory, "unpacked");
    public string GeneratedDirectory => Path.Combine(PayloadDirectory, "generated");
    public string AssetsDirectory => exportDirectory is null
        ? Path.Combine(PayloadDirectory, "assets")
        : Path.Combine(PayloadDirectory, "static", "assets");
    private string PayloadDirectory => exportDirectory is null
        ? WorkingDirectory
        : Path.Combine(WorkingDirectory, "payload");
    private readonly string projectRoot;
    private readonly string? exportDirectory;
    private readonly string contentLink;
    private bool preserveBackup;

    public ContentWorkspace(string projectRoot, string hostDirectory, string gamePath, string? exportDirectory = null)
    {
        this.projectRoot = projectRoot;
        this.exportDirectory = exportDirectory;
        // A new destination gives each export a clean set of files and protects
        // any previous export. Stage beside it so publication is a directory
        // rename even when the destination is on a different filesystem.
        if (exportDirectory is not null && Path.Exists(exportDirectory))
            throw new IOException($"Export destination already exists: {exportDirectory}");
        string stagingRoot = exportDirectory is null
            ? Path.Combine(projectRoot, ".cache", "xnbhack")
            : Path.GetDirectoryName(exportDirectory)!;
        WorkingDirectory = Path.Combine(stagingRoot, $".xnbhack-{Guid.NewGuid():N}");
        contentLink = Path.Combine(hostDirectory, "Content");
        string source = new[] { "Content", "../Resources/Content", "../../Resources/Content" }
            .Select(relative => Path.GetFullPath(Path.Combine(gamePath, relative)))
            .FirstOrDefault(Directory.Exists)
            ?? throw new DirectoryNotFoundException($"No Content folder found for {gamePath}.");

        // An existing directory may belong to a previous interrupted run or the
        // developer. Refuse to replace it rather than deleting an unknown tree.
        Directory.CreateSymbolicLink(contentLink, source);
        try
        {
            Directory.CreateDirectory(WorkingDirectory);
        }
        catch
        {
            Directory.Delete(contentLink);
            throw;
        }
    }

    public void PrepareGeneratedOutput()
    {
        // Only the checkout update needs to carry forward files owned by other tools.
        // A directory export contains just the catalogs and textures from this run.
        if (exportDirectory is not null) return;

        // The schema generator also owns files beneath generated/. Seed the
        // staged tree from existing output so rewriting asset catalogs does not
        // delete sibling artifacts such as generated/save-format/save.ts.
        string source = Path.Combine(projectRoot, "generated");
        Directory.CreateDirectory(GeneratedDirectory);
        CopyExistingTree(source, GeneratedDirectory);
        // Steam achievement images are maintained separately from game extraction.
        // Preserve only that owned folder; stale extracted assets must still expire.
        CopyExistingTree(Path.Combine(projectRoot, "static", "assets", "achievements"), Path.Combine(AssetsDirectory, "achievements"));
    }

    private static void CopyExistingTree(string source, string destination)
    {
        if (!Directory.Exists(source)) return;
        Directory.CreateDirectory(destination);
        foreach (string directory in Directory.EnumerateDirectories(source, "*", SearchOption.AllDirectories))
            Directory.CreateDirectory(Path.Combine(destination, Path.GetRelativePath(source, directory)));
        foreach (string file in Directory.EnumerateFiles(source, "*", SearchOption.AllDirectories))
            File.Copy(file, Path.Combine(destination, Path.GetRelativePath(source, file)));
    }

    public void Publish()
    {
        if (exportDirectory is not null)
        {
            // Keep the raw unpack in the disposable workspace. Release both
            // generated trees together, and let Move reject a destination that
            // appeared while the game was being unpacked.
            if (!Directory.Exists(GeneratedDirectory) || !Directory.Exists(AssetsDirectory))
                throw new DirectoryNotFoundException("Expected both generated catalogs and selected textures before publication.");
            Directory.Move(PayloadDirectory, exportDirectory);
            return;
        }

        // Publish the inputs and both derived trees as one recoverable operation.
        // A failed later move restores earlier directories too, so the editor
        // never keeps catalogs from one run paired with assets from another.
        var targets = new[]
        {
            (Source: OutputDirectory, Destination: Path.Combine(projectRoot, "content")),
            (Source: GeneratedDirectory, Destination: Path.Combine(projectRoot, "generated")),
            (Source: AssetsDirectory, Destination: Path.Combine(projectRoot, "static", "assets"))
        };
        var changed = new List<(string Destination, string Backup, bool HadPrevious)>();
        try
        {
            foreach (var target in targets)
            {
                Directory.CreateDirectory(Path.GetDirectoryName(target.Destination)!);
                string backup = Path.Combine(WorkingDirectory, $"previous-{changed.Count}");
                bool hadPrevious = Directory.Exists(target.Destination);
                if (hadPrevious) Directory.Move(target.Destination, backup);
                changed.Add((target.Destination, backup, hadPrevious));
                Directory.Move(target.Source, target.Destination);
            }
        }
        catch
        {
            foreach (var target in changed.AsEnumerable().Reverse())
            {
                try
                {
                    if (Directory.Exists(target.Destination)) Directory.Delete(target.Destination, recursive: true);
                    if (target.HadPrevious) Directory.Move(target.Backup, target.Destination);
                }
                catch
                {
                    // Keep every remaining backup if rollback cannot complete.
                    preserveBackup = true;
                    throw new IOException($"Could not restore previous output; recover backups from {WorkingDirectory}.");
                }
            }
            throw;
        }
    }

    public void Dispose()
    {
        // Delete only the link itself. Its target is the user's installed game.
        Directory.Delete(contentLink);
        if (!preserveBackup)
            Directory.Delete(WorkingDirectory, recursive: true);
    }
}

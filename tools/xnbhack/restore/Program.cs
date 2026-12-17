using System.ComponentModel;
using System.Diagnostics;
using System.Formats.Tar;
using System.IO.Compression;
using System.Security.Cryptography;
using AssetDump;

try
{
    if (args is not [var archive, var checksum, var output])
        throw new ArgumentException("Expected an encrypted archive, its SHA-256, and a new output directory.");
    string identity = Environment.GetEnvironmentVariable("AGE_IDENTITY") ?? "";
    if (string.IsNullOrWhiteSpace(identity))
        throw new InvalidOperationException("Set AGE_IDENTITY to the private age identity for this bundle.");

    string destination = Path.TrimEndingDirectorySeparator(Path.GetFullPath(output));
    if (Path.Exists(destination))
        throw new IOException($"Restore destination already exists: {destination}");

    // Stage next to the final directory so a successful restore publishes in
    // one rename, including when the destination is on a different volume.
    string workspace = Path.Combine(Path.GetDirectoryName(destination)!, $".restore-{Guid.NewGuid():N}");
    if (OperatingSystem.IsWindows())
        Directory.CreateDirectory(workspace);
    else
        Directory.CreateDirectory(workspace, UnixFileMode.UserRead | UnixFileMode.UserWrite | UnixFileMode.UserExecute);
    try
    {
        // Copy the ciphertext into private staging before verifying it. A
        // concurrent local edit to the original cannot change what age reads.
        using var ciphertext = File.Open(Path.Combine(workspace, "archive.age"), FileMode.CreateNew, FileAccess.ReadWrite, FileShare.None);
        using (var original = File.OpenRead(archive))
            original.CopyTo(ciphertext);
        ciphertext.Position = 0;
        if (!Convert.ToHexString(SHA256.HashData(ciphertext)).Equals(checksum, StringComparison.OrdinalIgnoreCase))
            throw new InvalidDataException("Resource bundle SHA-256 does not match the pin.");
        ciphertext.Position = 0;

        using var age = BundledAge.Open(Directory.GetCurrentDirectory());
        string payload = Path.Combine(workspace, "payload");
        Directory.CreateDirectory(payload);
        Restore(age.Executable, identity, ciphertext, workspace, payload);
        if (!Directory.Exists(Path.Combine(payload, "generated")) ||
            !Directory.Exists(Path.Combine(payload, "static", "assets")))
            throw new InvalidDataException("The archive must contain generated catalogs and extracted textures.");

        Directory.Move(payload, destination);
        Console.WriteLine($"Restored game resources to {destination}.");
    }
    finally
    {
        Directory.Delete(workspace, recursive: true);
    }
    return 0;
}
catch (Exception error)
{
    Console.Error.WriteLine(error.Message);
    return 1;
}

static void Restore(string executable, string identity, Stream ciphertext, string workspace, string payload)
{
    // Keep the key out of command arguments and the child environment. The
    // temporary identity file lives beside the staged files and is removed
    // with them even if decryption or extraction fails.
    string identityPath = Path.Combine(workspace, "identity");
    var keyOptions = new FileStreamOptions { Mode = FileMode.CreateNew, Access = FileAccess.Write };
    if (!OperatingSystem.IsWindows())
        keyOptions.UnixCreateMode = UnixFileMode.UserRead | UnixFileMode.UserWrite;
    using (var key = new StreamWriter(File.Open(identityPath, keyOptions)))
        key.WriteLine(identity.Trim());

    var start = new ProcessStartInfo(executable)
    {
        UseShellExecute = false,
        RedirectStandardInput = true,
        RedirectStandardOutput = true,
    };
    start.Environment.Remove("AGE_IDENTITY");
    start.ArgumentList.Add("--decrypt");
    start.ArgumentList.Add("--identity");
    start.ArgumentList.Add(identityPath);
    using var age = Process.Start(start) ?? throw new IOException("Could not start bundled age.");

    // Feed ciphertext while consuming plaintext to keep both pipes moving.
    // Drain past the TAR end marker and wait for age authentication before
    // allowing the extracted directory to become visible to the build.
    Task feed = Feed(age.StandardInput.BaseStream, ciphertext);
    try
    {
        using var gzip = new GZipStream(age.StandardOutput.BaseStream, CompressionMode.Decompress, leaveOpen: true);
        Extract(gzip, payload);
        gzip.CopyTo(Stream.Null);
        age.StandardOutput.BaseStream.CopyTo(Stream.Null);
        age.WaitForExit();
        if (age.ExitCode != 0)
            throw new IOException($"age decryption failed (exit code {age.ExitCode}).");
        feed.GetAwaiter().GetResult();
    }
    catch
    {
        // The child can exit between the check and Kill. Preserve the
        // original archive or pipe error if process cleanup also fails.
        try { if (!age.HasExited) age.Kill(); }
        catch (InvalidOperationException) { }
        catch (Win32Exception) { }

        // Even when Kill raced with exit, wait for the process handle to settle.
        try { age.WaitForExit(); }
        catch (InvalidOperationException) { }
        catch (Win32Exception) { }
        // Observe the feeder before the caller disposes its ciphertext stream.
        try { feed.GetAwaiter().GetResult(); }
        catch (IOException) { }
        catch (ObjectDisposedException) { }
        throw;
    }
}

static async Task Feed(Stream input, Stream ciphertext)
{
    using (input)
        await ciphertext.CopyToAsync(input);
}

static void Extract(Stream tar, string payload)
{
    using var entries = new TarReader(tar, leaveOpen: true);
    while (entries.GetNextEntry() is { } entry)
    {
        // The exporter emits only regular files and directories under these
        // roots. Reject links and ambiguous path components before writing.
        bool directory = entry.EntryType == TarEntryType.Directory;
        bool file = entry.EntryType is TarEntryType.RegularFile or TarEntryType.V7RegularFile;
        string name = entry.Name.TrimEnd('/');
        bool allowed = name.StartsWith("generated/", StringComparison.Ordinal) ||
            name.StartsWith("static/assets/", StringComparison.Ordinal) ||
            (directory && name is "generated" or "static" or "static/assets");
        if ((!directory && !file) || !allowed ||
            name.Split('/').Any(part => part is "" or "." or ".." ||
                part.Contains('\\') || part.Contains(':') || part.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0 ||
                part.EndsWith('.') || part.EndsWith(' ')))
            throw new InvalidDataException($"Unsupported resource archive entry: {entry.Name}");

        string target = Path.Combine(payload, name);
        if (directory)
            Directory.CreateDirectory(target);
        else
        {
            Directory.CreateDirectory(Path.GetDirectoryName(target)!);
            using var output = File.Open(target, FileMode.CreateNew, FileAccess.Write);
            entry.DataStream?.CopyTo(output);
        }
    }
}

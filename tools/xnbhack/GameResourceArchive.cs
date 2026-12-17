using System.ComponentModel;
using System.Diagnostics;
using System.Formats.Tar;
using System.IO.Compression;
using System.Security.Cryptography;

namespace AssetDump;

/// <summary>Package the same resource tree used by directory exports for a public age recipient.</summary>
internal static class GameResourceArchive
{
    public static void CheckRecipient(string executable, string recipient)
    {
        // Fail before unpacking thousands of game files if age is missing or
        // rejects the public recipient. Encrypt an empty stream and discard it.
        if (!recipient.StartsWith("age1", StringComparison.Ordinal))
            throw new ArgumentException("Pass a public age recipient beginning with age1.");
        using var age = Start(executable, recipient);
        age.StandardInput.Close();
        age.StandardOutput.BaseStream.CopyTo(Stream.Null);
        Complete(age);
    }

    public static string Publish(string payload, string stagingDirectory, string destination, string executable, string recipient)
    {
        // Only the encrypted archive is written to disk. Stream tar through
        // gzip straight into age, with generated/ and static/ at the archive root.
        string stagedArchive = Path.Combine(stagingDirectory, "resources.tar.gz.age");
        using var age = Start(executable, recipient, stagedArchive);
        try
        {
            using var gzip = new GZipStream(age.StandardInput.BaseStream, CompressionLevel.Optimal);
            TarFile.CreateFromDirectory(payload, gzip, includeBaseDirectory: false);
        }
        catch
        {
            // An interrupted write must not leave a child process holding the
            // staged archive open when the workspace tries to clean up.
            // The child can exit between the check and Kill. Preserve the
            // original archive or pipe error if process cleanup also fails.
            try { if (!age.HasExited) age.Kill(); }
            catch (InvalidOperationException) { }
            catch (Win32Exception) { }

            // Even when Kill raced with exit, wait for the process handle to settle.
            try { age.WaitForExit(); }
            catch (InvalidOperationException) { }
            catch (Win32Exception) { }
            throw;
        }
        Complete(age);

        // Hash the ciphertext for the release pin, and expose it only once the
        // encryption and hash succeed. Move rejects a destination claimed mid-run.
        string hash;
        using (var encrypted = File.OpenRead(stagedArchive))
            hash = Convert.ToHexString(SHA256.HashData(encrypted)).ToLowerInvariant();
        File.Move(stagedArchive, destination);
        return hash;
    }

    private static Process Start(string executable, string recipient, string? output = null)
    {
        var start = new ProcessStartInfo(executable)
        {
            UseShellExecute = false,
            RedirectStandardInput = true,
            RedirectStandardOutput = output is null,
        };
        start.ArgumentList.Add("--encrypt");
        start.ArgumentList.Add("--recipient");
        start.ArgumentList.Add(recipient);
        if (output is not null)
        {
            start.ArgumentList.Add("--output");
            start.ArgumentList.Add(output);
        }
        try
        {
            return Process.Start(start) ?? throw new IOException("Could not start age.");
        }
        catch (Win32Exception error)
        {
            throw new IOException("Could not start the bundled age executable.", error);
        }
    }

    private static void Complete(Process age)
    {
        age.WaitForExit();
        if (age.ExitCode != 0)
            throw new IOException($"age encryption failed (exit code {age.ExitCode}).");
    }
}

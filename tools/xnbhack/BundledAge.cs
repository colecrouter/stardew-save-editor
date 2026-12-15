using System.Formats.Tar;
using System.IO.Compression;
using System.Runtime.InteropServices;
using System.Security.Cryptography;

namespace AssetDump;

/// <summary>Resolve a pinned reference age binary without depending on a system installation.</summary>
internal sealed class BundledAge : IDisposable
{
    private const string Version = "v1.4.0";
    private readonly string workspace;
    public string Executable { get; }

    private BundledAge(string workspace, string executable)
    {
        this.workspace = workspace;
        Executable = executable;
    }

    public static BundledAge Open(string projectRoot)
    {
        // The pins are the SHA-256 digests of the official release archives.
        // Select by the host CPU so the executable runs even under a managed
        // runtime using a different architecture.
        string system = OperatingSystem.IsWindows() ? "windows"
            : OperatingSystem.IsMacOS() ? "darwin"
            : OperatingSystem.IsLinux() ? "linux"
            : "";
        var (architecture, digest) = (system, RuntimeInformation.OSArchitecture) switch
        {
            ("linux", Architecture.X64) => ("amd64", "63d2f666efd5456eff86c956449ecb322f2b6eb6c5a5af4714ebb318650867cd"),
            ("linux", Architecture.Arm64) => ("arm64", "2d6f8a8c3eb30f365103993601a71fce71e57eeccf6a4c43c42192f899eab436"),
            ("darwin", Architecture.X64) => ("amd64", "1e85787809b37cd1917f67029f47f47ee9c9940545beb1f60e08ee5feac3fade"),
            ("darwin", Architecture.Arm64) => ("arm64", "4df1e454ac5385da12332df159e74c1c834cd59aac80dc084d0dcac3a9ce4876"),
            ("windows", Architecture.X64) => ("amd64", "127128b0b996b289f83515cf623665c720260cbfbb3546fbf5954e5f50b7b45f"),
            ("windows", Architecture.Arm64) => ("arm64", "30ba340886f9841ba92b6b53c486356ba80d6f8646894e7397cce73d7b5d22a3"),
            _ => throw new PlatformNotSupportedException($"Encrypted exports require a supported age release for {RuntimeInformation.OSDescription} ({RuntimeInformation.OSArchitecture})."),
        };
        bool zip = system == "windows";
        string name = $"age-{Version}-{system}-{architecture}.{(zip ? "zip" : "tar.gz")}";
        string cache = Path.Combine(projectRoot, ".cache", "xnbhack", "tools", "age", Version);
        string workspace = Path.Combine(cache, $".age-{Guid.NewGuid():N}");
        Directory.CreateDirectory(workspace);
        try
        {
            string cachedArchive = Path.Combine(cache, name);
            // Recheck the cache on each use. Download into private staging so
            // concurrent exporters can only observe complete, verified archives.
            if (!File.Exists(cachedArchive) || !MatchesDigest(cachedArchive, digest))
            {
                Console.WriteLine($"Downloading bundled age {Version} ({system}-{architecture})...");
                string downloaded = Path.Combine(workspace, name);
                using (var client = new HttpClient())
                using (var source = client.GetStreamAsync($"https://github.com/FiloSottile/age/releases/download/{Version}/{name}").GetAwaiter().GetResult())
                using (var destination = File.Create(downloaded))
                    source.CopyTo(destination);
                if (!MatchesDigest(downloaded, digest))
                    throw new IOException($"The downloaded age release failed its SHA-256 check: {name}");
                try
                {
                    File.Move(downloaded, cachedArchive, overwrite: true);
                }
                catch (IOException) when (File.Exists(cachedArchive) && MatchesDigest(cachedArchive, digest))
                {
                    // Another exporter installed the same release while this
                    // download was in flight and may have the archive open.
                }
            }

            string executable = Path.Combine(workspace, zip ? "age.exe" : "age");
            // Copy only the expected executable. Archive entry names never
            // control where files are written in the workspace.
            using var archive = File.OpenRead(cachedArchive);
            if (zip)
            {
                using var entries = new ZipArchive(archive, ZipArchiveMode.Read);
                var entry = entries.GetEntry("age/age.exe")
                    ?? throw new InvalidDataException($"Missing age.exe in {name}.");
                using var binary = entry.Open();
                using var output = File.Create(executable);
                binary.CopyTo(output);
            }
            else
            {
                using var gzip = new GZipStream(archive, CompressionMode.Decompress);
                using var entries = new TarReader(gzip);
                TarEntry? entry;
                do { entry = entries.GetNextEntry(); }
                while (entry is not null && entry.Name != "age/age");
                using var binary = entry?.DataStream
                    ?? throw new InvalidDataException($"Missing age in {name}.");
                using (var output = File.Create(executable))
                    binary.CopyTo(output);
                if (!OperatingSystem.IsWindows())
                    File.SetUnixFileMode(executable, UnixFileMode.UserRead | UnixFileMode.UserExecute);
            }
            return new BundledAge(workspace, executable);
        }
        catch
        {
            Directory.Delete(workspace, recursive: true);
            throw;
        }
    }

    private static bool MatchesDigest(string file, string expected)
    {
        using var data = File.OpenRead(file);
        return Convert.ToHexString(SHA256.HashData(data)).Equals(expected, StringComparison.OrdinalIgnoreCase);
    }

    public void Dispose() => Directory.Delete(workspace, recursive: true);
}

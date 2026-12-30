namespace Remote.Integrations.Ssh;

/// <summary>One range of bytes of a file, both ends included.</summary>
public readonly record struct ByteRange(long Start, long End)
{
    public long Length => End - Start + 1;
}

public enum RangeKind { None, Single, Multiple, Unsatisfiable, Invalid }

/// <summary>The answer to a <c>Range</c> header (RFC 9110, bytes only): which kind it is and the ranges that fit the file.</summary>
public sealed record RangeAnswer(RangeKind Kind, IReadOnlyList<ByteRange> Ranges);

/// <summary>
/// Reads the Range header of a download. No header: the whole file. One range: a 206 with that part. Several ranges: the server may answer with the whole file (the door does), the parse still tells them apart. A range that begins behind the end
/// of the file is unsatisfiable (416); a header that is none (another unit, nonsense) is ignored as the RFC says (<see cref="RangeKind.Invalid"/>: the whole file).
/// </summary>
public static class ByteRanges
{
    public static RangeAnswer Parse(string? header, long length)
    {
        if (string.IsNullOrWhiteSpace(header)) return new(RangeKind.None, []);
        var h = header.Trim();
        if (!h.StartsWith("bytes=", StringComparison.OrdinalIgnoreCase) || h.Length > 512) return new(RangeKind.Invalid, []);
        var list = new List<ByteRange>();
        var specs = 0;
        foreach (var part in h[6..].Split(',', StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries))
        {
            specs++;
            var dash = part.IndexOf('-');
            if (dash < 0) return new(RangeKind.Invalid, []);
            var a = part[..dash].Trim();
            var b = part[(dash + 1)..].Trim();
            long start, end;
            if (a.Length == 0)
            {
                // the last n bytes
                if (!long.TryParse(b, out var n) || n <= 0) return new(RangeKind.Invalid, []);
                if (length == 0) continue;
                start = Math.Max(0, length - n); end = length - 1;
            }
            else
            {
                if (!long.TryParse(a, out start) || start < 0) return new(RangeKind.Invalid, []);
                if (b.Length == 0) end = length - 1;
                else if (!long.TryParse(b, out end) || end < start) return new(RangeKind.Invalid, []);
                if (start >= length) continue;                       // behind the end: this one cannot be served
                end = Math.Min(end, length - 1);
            }
            list.Add(new ByteRange(start, end));
        }
        if (specs == 0) return new(RangeKind.Invalid, []);
        if (list.Count == 0) return new(RangeKind.Unsatisfiable, []);
        return new(list.Count == 1 ? RangeKind.Single : RangeKind.Multiple, list);
    }
}

/// <summary>Paths of the file panel: what the person sends is relative to what SFTP shows (the home of the login), never leaves it by "..", and the names in a ZIP can not climb out of the folder that is unpacked.</summary>
public static class SftpPaths
{
    public const int MaxLength = 1024, MaxZipEntries = 5000, MaxDepth = 24;

    /// <summary>
    /// The absolute path of a requested path. Empty is the working directory (<paramref name="home"/>). A relative path is joined to it, an absolute one (as the list showed it) is kept. Null when it holds "..", a control character, a backslash or is too long.
    /// "." and doubled slashes are dropped.
    /// </summary>
    public static string? Resolve(string? requested, string home)
    {
        var p = requested ?? "";
        if (p.Length > MaxLength || p.Any(c => char.IsControl(c) || c == '\\')) return null;
        var parts = new List<string>();
        foreach (var seg in p.Split('/'))
        {
            if (seg is "" or ".") continue;
            if (seg == "..") return null;
            parts.Add(seg);
        }
        var baseDir = home.TrimEnd('/');
        var joined = p.StartsWith('/') ? "/" + string.Join('/', parts) : (parts.Count == 0 ? (baseDir.Length == 0 ? "/" : baseDir) : baseDir + "/" + string.Join('/', parts));
        return joined.Length == 0 ? "/" : joined;
    }

    /// <summary>The last part of a path (the name of a file or folder), or null for the root.</summary>
    public static string? NameOf(string absolute)
    {
        var n = absolute.TrimEnd('/');
        var i = n.LastIndexOf('/');
        var name = i < 0 ? n : n[(i + 1)..];
        return name.Length == 0 ? null : name;
    }

    /// <summary>A name of an entry inside a ZIP: only the given parts, joined by "/", none empty, "." or "..", no control character, no slash or backslash inside a part. Null when a part is unusable (the entry is left out).</summary>
    public static string? ZipName(IEnumerable<string> parts)
    {
        var list = new List<string>();
        foreach (var raw in parts)
        {
            if (string.IsNullOrEmpty(raw) || raw is "." or ".." || raw.Any(c => char.IsControl(c) || c is '/' or '\\') || raw.Length > 255) return null;
            list.Add(raw);
        }
        return list.Count == 0 || list.Count > MaxDepth + 1 ? null : string.Join('/', list);          // the folder itself and MaxDepth levels in it
    }
}

/// <summary>The host-key check of the file panel is the shell's: only the key that is stored for the connection opens it. No stored key (the person never opened the terminal) or another key refuses; nothing is accepted here and nothing is written.</summary>
public static class SftpHostKey
{
    public static bool Allows(string? stored, SshHostKey presented) => HostKeyPolicy.Decide(stored, null, presented) == HostKeyDecision.Known;
}

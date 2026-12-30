using Remote.Integrations.Ssh;

namespace Remote.Sessions;

/// <summary>One entry of a folder tree: its path on the computer and the way down from the folder.</summary>
public sealed record TreeItem(SftpEntry Entry, string Path, string[] Parts);

/// <summary>
/// What a look through a folder finds, counted the same for a copy from computer to computer and for a folder as a ZIP: the entries (a folder before what is in it), the links, which are not followed, and what cannot
/// be read or named (<see cref="LeftOut"/>); links and left-out entries by their way down from the folder. The whole tree is looked through before anything goes out, so a limit stops the transfer before it starts.
/// </summary>
public sealed record SftpTree(List<TreeItem> Items, int Files, long Bytes, List<string> Links, List<string> LeftOut)
{
    /// <summary>At most <see cref="SftpPaths.MaxZipEntries"/> entries, <see cref="SftpPaths.MaxDepth"/> levels and <paramref name="maxBytes"/>: beyond that, or when the folder itself cannot be read, a <see cref="CopyFailed"/>.</summary>
    public static async Task<SftpTree> ScanAsync(ISftpSource source, string folder, string name, long maxBytes, CancellationToken ct)
    {
        var items = new List<TreeItem>();
        var links = new List<string>();
        var leftOut = new List<string>();
        var work = new Queue<(string Path, string[] Parts)>();
        work.Enqueue((folder, []));
        var files = 0;
        long bytes = 0;
        while (work.TryDequeue(out var dir))
        {
            IReadOnlyList<SftpEntry> list;
            try { list = await Task.Run(() => source.List(dir.Path, SftpPaths.MaxZipEntries + 1), ct); }
            catch (Exception e) when (e is not OperationCanceledException)
            {
                if (dir.Parts.Length == 0) throw new CopyFailed(CopyCodes.ReadFailed, name, e);
                leftOut.Add(string.Join('/', dir.Parts));
                continue;
            }
            foreach (var e in list.OrderBy(x => x.Name, StringComparer.Ordinal))
            {
                if (e.IsLink) { links.Add(string.Join('/', [.. dir.Parts, e.Name])); continue; }
                if (!CopyNames.Valid(e.Name)) { leftOut.Add(string.Join('/', [.. dir.Parts, e.Name])); continue; }
                if (dir.Parts.Length >= SftpPaths.MaxDepth) throw new CopyFailed(CopyCodes.TooDeep);
                if (items.Count >= SftpPaths.MaxZipEntries) throw new CopyFailed(CopyCodes.TooManyEntries);
                var item = new TreeItem(e, CopyNames.Join(dir.Path, e.Name), [.. dir.Parts, e.Name]);
                items.Add(item);
                if (e.IsDirectory) { work.Enqueue((item.Path, item.Parts)); continue; }
                files++;
                bytes += e.Size;
                if (bytes > maxBytes) throw new CopyFailed(CopyCodes.TooBig);
            }
        }
        return new SftpTree(items, files, bytes, links, leftOut);
    }
}

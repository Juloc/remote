using System.Collections.Concurrent;
using Remote.Integrations;
using Remote.Integrations.Ssh;

namespace Remote.Sessions;

/// <summary>What a copy starts with, checked by the service: two logins (the job disposes them), what to copy and where, and whose it is.</summary>
public sealed record CopyOrder(Guid UserId, string UserName, string? Ip, SftpLogin From, SftpLogin To, string SourcePath, SftpEntry Source, string Folder, string Conflict, long MaxBytes,
    Func<CancellationToken, Task<ISftpSource?>> ReopenTarget);

/// <summary>One copy from server to server: its counters and how it ended. Held in memory only.</summary>
public sealed class CopyJob(Guid userId, string name)
{
    public Guid Id { get; } = Guid.NewGuid();
    public Guid UserId { get; } = userId;
    public CancellationTokenSource Cancel { get; } = new();
    public Task Done { get; set; } = Task.CompletedTask;
    public DateTimeOffset? EndedAt { get; set; }

    private readonly object _gate = new();
    private string _state = "running";
    private int _files, _links, _skipped;
    private long _bytes;
    private int? _totalFiles;
    private long? _totalBytes;
    private string? _error, _errorName, _partLeft, _placed;

    public CopyState State { get { lock (_gate) return new(Id, _state, name, _files, _totalFiles, _bytes, _totalBytes, _links, _skipped, _error, _errorName, _partLeft, _placed); } }

    public void AddBytes(int n) { lock (_gate) _bytes += n; }
    public void AddFile() { lock (_gate) _files++; }
    public void Placed(string as_) { lock (_gate) _placed = as_; }
    public void AddSkipped() { lock (_gate) _skipped++; }
    public void Totals(int files, long bytes, int links, int skipped) { lock (_gate) { _totalFiles = files; _totalBytes = bytes; _links = links; _skipped += skipped; } }
    public void End(string state, string? error, string? errorName, string? partLeft) { lock (_gate) { _state = state; _error = error; _errorName = errorName; _partLeft = partLeft; } }

    public void Stop()
    {
        try { Cancel.Cancel(); }
        catch (ObjectDisposedException) { /* ended */ }
    }
}

/// <summary>
/// The copies of the persons (decision 40): started by a service, asked for their state, cancelled; in memory, so a restart ends them. A person has <see cref="SftpFiles.PerPerson"/> places for writing, shared by copies and uploads.
/// The base's job queue is not used: it keeps the payload (paths and names) in the database and runs a job again after a restart.
/// </summary>
public sealed class CopyJobs
{
    public static readonly TimeSpan Kept = TimeSpan.FromMinutes(10);

    private sealed record Item(SftpEntry Entry, string Path, string[] Parts);

    private readonly ConcurrentDictionary<Guid, CopyJob> _jobs = new();
    private readonly Dictionary<Guid, int> _busy = [];
    private readonly TransferAudit _audit;
    private readonly TimeProvider _time;
    private readonly ILogger<CopyJobs> _log;

    public CopyJobs(TransferAudit audit, TimeProvider time, ILogger<CopyJobs> log, IHostApplicationLifetime life)
    {
        (_audit, _time, _log) = (audit, time, log);
        life.ApplicationStopping.Register(() => { foreach (var job in _jobs.Values) job.Stop(); });
    }

    /// <summary>One of the person's places for writing; null when all are taken.</summary>
    public IDisposable? TryEnter(Guid userId)
    {
        lock (_busy)
        {
            var n = _busy.GetValueOrDefault(userId);
            if (n >= SftpFiles.PerPerson) return null;
            _busy[userId] = n + 1;
        }
        return new Place(this, userId);
    }

    private sealed class Place(CopyJobs owner, Guid who) : IDisposable
    {
        private int _done;
        public void Dispose()
        {
            if (Interlocked.Exchange(ref _done, 1) == 1) return;
            lock (owner._busy)
                if (owner._busy.GetValueOrDefault(who) is var n && n <= 1) owner._busy.Remove(who);
                else owner._busy[who] = n - 1;
        }
    }

    /// <summary>The person's own job; another person's and an unknown id answer alike.</summary>
    public CopyJob? Find(Guid userId, Guid id) => _jobs.TryGetValue(id, out var job) && job.UserId == userId ? job : null;

    public CopyJob Start(CopyOrder order, IDisposable place)
    {
        var now = _time.GetUtcNow();
        foreach (var (id, old) in _jobs) if (old.EndedAt is { } ended && now - ended > Kept) _jobs.TryRemove(id, out _);
        var job = new CopyJob(order.UserId, order.Source.Name);
        _jobs[job.Id] = job;
        job.Done = Task.Run(() => RunAsync(job, order, place));
        return job;
    }

    private async Task RunAsync(CopyJob job, CopyOrder order, IDisposable place)
    {
        var writer = new SftpWriter(order.To.Source, order.ReopenTarget);
        using var cap = new CancellationTokenSource(SftpFiles.ZipMaxTime, _time);
        using var linked = CancellationTokenSource.CreateLinkedTokenSource(job.Cancel.Token, cap.Token);
        var (state, code, name) = ("done", (string?)null, (string?)null);
        try { await CopyAsync(job, order, writer, linked.Token); }
        catch (Exception e)
        {
            if (job.Cancel.IsCancellationRequested) state = "cancelled";
            else
            {
                (state, code, name) = e is CopyFailed f ? ("failed", f.Code, f.Name) : ("failed", cap.IsCancellationRequested ? CopyCodes.Timeout : CopyCodes.WriteFailed, null);
                if (e is not CopyFailed) _log.LogWarning("A copy stopped: {Kind}", e.GetType().Name);
            }
        }
        finally
        {
            order.From.Dispose();
            order.To.Dispose();
        }
        var counted = job.State;
        var result = state switch { "done" => "ok", "cancelled" => "cancelled", _ => code == CopyCodes.TooBig ? "too_big" : code == CopyCodes.Exists ? "exists" : "failed" };
        try
        {
            // one line per direction, like the downloads: the connection, files, bytes and the result; never a name or a path
            await _audit.WriteAsync(order.UserName, order.Ip, new TransferRecord(TransferDirection.Down, order.From.ConnectionId, counted.Files, counted.Bytes, result, "sftp"));
            await _audit.WriteAsync(order.UserName, order.Ip, new TransferRecord(TransferDirection.Up, order.To.ConnectionId, counted.Files, counted.Bytes, result, "sftp"));
        }
        catch (Exception e) { _log.LogWarning(e, "The audit lines of a copy could not be written"); }
        job.EndedAt = _time.GetUtcNow();
        place.Dispose();            // before the end is told: who sees it may start the next one
        job.End(state, code, name, writer.PartLeft);
    }

    private async Task CopyAsync(CopyJob job, CopyOrder order, SftpWriter writer, CancellationToken ct)
    {
        var top = await writer.EntriesAsync(order.Folder, ct);
        if (!order.Source.IsDirectory)
        {
            if (order.Source.Size > order.MaxBytes) throw new CopyFailed(CopyCodes.TooBig);
            job.Totals(1, order.Source.Size, 0, 0);
            await FileAsync(job, order, writer, order.SourcePath, order.Folder, order.Source.Name, order.Source.Size, order.Conflict, ct, placed: job.Placed);
            return;
        }

        // the whole tree is looked through before anything is written: the limits hold, the totals are known, and a copy that lands inside its own source (two connections to one computer) cannot feed itself
        var items = await ScanAsync(job, order, ct);

        var merge = order.Conflict == CopyConflicts.Replace && top.ContainsKey(order.Source.Name);
        if (merge && top[order.Source.Name] is not { IsDirectory: true, IsLink: false }) throw new CopyFailed(CopyCodes.ExistsKind, order.Source.Name);
        var root = CopyNames.Join(order.Folder, merge ? order.Source.Name : SftpWriter.FreeName(order.Source.Name, order.Conflict, top, folder: true));
        job.Placed(SftpPaths.NameOf(root)!);
        var folders = new Dictionary<string, Dictionary<string, SftpEntry>>(StringComparer.Ordinal);
        if (!merge) { await writer.MakeDirectoryAsync(root, ct); folders[root] = []; }
        var each = order.Conflict == CopyConflicts.Replace ? CopyConflicts.Replace : CopyConflicts.Ask;

        foreach (var item in items)
        {
            ct.ThrowIfCancellationRequested();
            var parent = item.Parts.Length == 1 ? root : CopyNames.Join(root, string.Join('/', item.Parts[..^1]));
            var name = item.Parts[^1];
            if (!item.Entry.IsDirectory)
            {
                await FileAsync(job, order, writer, item.Path, parent, name, item.Entry.Size, each, ct, tolerate: true);
                continue;
            }
            var path = CopyNames.Join(parent, name);
            if (!folders.TryGetValue(parent, out var here)) folders[parent] = here = await writer.EntriesAsync(parent, ct);
            if (!here.TryGetValue(name, out var old)) { await writer.MakeDirectoryAsync(path, ct); folders[path] = []; }
            else if (old is not { IsDirectory: true, IsLink: false }) throw new CopyFailed(CopyCodes.ExistsKind, name);      // a link in the target is not followed either
        }
    }

    // folders before what is in them
    private static async Task<List<Item>> ScanAsync(CopyJob job, CopyOrder order, CancellationToken ct)
    {
        var items = new List<Item>();
        var work = new Queue<(string Path, string[] Parts)>();
        work.Enqueue((order.SourcePath, []));
        int files = 0, links = 0, skipped = 0;
        long bytes = 0;
        while (work.TryDequeue(out var dir))
        {
            IReadOnlyList<SftpEntry> list;
            try { list = await Task.Run(() => order.From.Source.List(dir.Path, SftpPaths.MaxZipEntries + 1), ct); }
            catch (Exception e) when (e is not OperationCanceledException)
            {
                if (dir.Parts.Length == 0) throw new CopyFailed(CopyCodes.ReadFailed, order.Source.Name, e);
                skipped++;
                continue;
            }
            foreach (var e in list.OrderBy(x => x.Name, StringComparer.Ordinal))
            {
                if (e.IsLink) { links++; continue; }
                if (!CopyNames.Valid(e.Name)) { skipped++; continue; }
                if (dir.Parts.Length >= SftpPaths.MaxDepth) throw new CopyFailed(CopyCodes.TooDeep);
                if (items.Count >= SftpPaths.MaxZipEntries) throw new CopyFailed(CopyCodes.TooManyEntries);
                var item = new Item(e, CopyNames.Join(dir.Path, e.Name), [.. dir.Parts, e.Name]);
                items.Add(item);
                if (e.IsDirectory) { work.Enqueue((item.Path, item.Parts)); continue; }
                files++;
                bytes += e.Size;
                if (bytes > order.MaxBytes) throw new CopyFailed(CopyCodes.TooBig);
            }
        }
        job.Totals(files, bytes, links, skipped);
        return items;
    }

    private static async Task FileAsync(CopyJob job, CopyOrder order, SftpWriter writer, string from, string folder, string name, long size, string conflict, CancellationToken ct, bool tolerate = false, Action<string>? placed = null)
    {
        Stream data;
        try { data = await Task.Run(() => order.From.Source.OpenRead(from), ct); }
        catch (Exception e) when (e is not OperationCanceledException)
        {
            if (!tolerate) throw new CopyFailed(CopyCodes.ReadFailed, name, e);
            job.AddSkipped();           // no permission, gone: the folder goes on, the state says it
            return;
        }
        using (data)
        {
            var got = await writer.PlaceAsync(folder, name, data, size, conflict, job.AddBytes, ct);
            placed?.Invoke(got);
        }
        job.AddFile();
    }
}

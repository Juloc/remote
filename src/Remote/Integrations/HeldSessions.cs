using Remote.Integrations.Display;
using Microsoft.Extensions.Logging;

namespace Remote.Integrations;

/// <summary>
/// One session that may outlive its browser (docs/SESSION-KEEP.md): who owns it, how it is named and what stands between two browsers. What runs behind it (a picture or a shell) is the subclass.
/// </summary>
public abstract class KeptLive
{
    public string Token = NewToken();                    // under the list's gate: a new one with every take-over (Rotate)
    public readonly Queue<string> RetiredTokens = new(); // under the list's gate: the last replaced tokens; they answer "taken", never the session
    public volatile bool EndedElsewhere;                 // the person ended it on another device: tell the viewer
    public required Guid Owner;
    public required CancellationTokenSource Stop;
    public required SessionLease Lease;
    public readonly string Handle = NewHandle();         // public: stands in the list and in the ticket to take; opens nothing alone
    public Guid AppSession;                              // the app session that held it last (Guid.Empty: unknown)
    public KeptInfo? Info;
    public required DateTimeOffset StartedAt;
    public DateTimeOffset? DetachedSince;                // under Gate; null while a browser is on it
    public Func<CancellationToken, Task<bool>> Alive = _ => Task.FromResult(true);

    // One browser at a time: who attaches takes the place of the one before (Cancel), waits until it is done and then holds the lock.
    public readonly SemaphoreSlim AttachLock = new(1, 1);
    public CancellationTokenSource? Attached;            // under Gate: stops the running attachment so the next browser takes it
    public CancellationTokenSource? Claim;               // under Gate: the resume that waits for the lock or is just attaching; a newer one takes its place
    public volatile bool Detached;                       // no browser on it
    public volatile bool Ended;
    public volatile bool TakenOver;                      // another browser attached while this one was on it: the old one is told "taken"
    public CancellationTokenSource? Waiting;             // drop and time limit
    public readonly Lock Gate = new();

    private static string NewToken() => Random(24);
    private static string NewHandle() => Random(16);      // 128 bit, never the token
    internal static string Random(int bytes) => Convert.ToBase64String(System.Security.Cryptography.RandomNumberGenerator.GetBytes(bytes)).Replace('+', '-').Replace('/', '_').TrimEnd('=');
    internal void Retoken() => Token = NewToken();

    /// <summary>No browser from now on: the subclass stops encoding, drops what nobody reads. Ends when <paramref name="ct"/> is cancelled or with <see cref="UnparkAsync"/>.</summary>
    protected internal virtual void Park(CancellationToken ct) { }

    /// <summary>A browser is back (the parking token is cancelled already).</summary>
    protected internal virtual Task UnparkAsync() => Task.CompletedTask;

    /// <summary>Ends what runs behind the session (the stop token is cancelled already) and gives back its place; called once.</summary>
    protected internal abstract Task CloseAsync();
}

/// <summary>
/// The one list of the sessions that are kept (pictures and terminals): tokens and handles, one browser at a time, the time a session waits, the limits per person, and the ways it ends. Everything is per person; unknown,
/// ended and foreign give the same answer.
/// </summary>
public sealed class HeldSessions(ILogger log, TimeSpan? keep = null, TimeProvider? time = null)
{
    public static readonly TimeSpan WaitCheck = TimeSpan.FromSeconds(10);      // how often a waiting session looks whether the app session still holds (signing out ends it)
    public const int MaxKeepSeconds = 3600;
    public const int MaxUnwatchedPerUser = 4;
    private const int MaxRetiredTokens = 8;

    private readonly TimeProvider _time = time ?? TimeProvider.System;     // CODE-05
    private readonly Dictionary<string, KeptLive> _byToken = [];
    private readonly Dictionary<string, KeptLive> _byHandle = [];
    private readonly Lock _gate = new();

    public DateTimeOffset Now => _time.GetUtcNow();

    /// <summary>How long a session lives without a browser; null: not at all.</summary>
    public TimeSpan? Keep { get; private set; } = Normalize(keep);

    private static TimeSpan? Normalize(TimeSpan? k) => k is { } v && v >= TimeSpan.FromSeconds(1) ? (v > TimeSpan.FromSeconds(MaxKeepSeconds) ? TimeSpan.FromSeconds(MaxKeepSeconds) : v) : null;

    /// <summary>Changes how long a session lives on without a browser (the setting, read at every new session); waiting ones keep their time.</summary>
    public void SetKeep(TimeSpan? value) => Keep = Normalize(value);

    /// <summary>Is told when the server itself ends a waiting session to make room (reason "limit"); errors stop nothing.</summary>
    public Func<ScreenRelay.KeptSession, string, Task>? Ended { get; set; }

    public int DetachedCount { get { lock (_gate) return Distinct().Count(l => l.Detached); } }

    private IEnumerable<KeptLive> Distinct() => _byToken.Values.Distinct();

    /// <summary>The live sessions of one kind (a snapshot).</summary>
    public IReadOnlyList<T> All<T>() where T : KeptLive { lock (_gate) return [.. Distinct().OfType<T>()]; }

    /// <summary>Puts a new session in the list; with <see cref="KeptLive.Info"/> it is also listed and can be taken (a quick picture has none).</summary>
    public void Add(KeptLive live)
    {
        lock (_gate)
        {
            _byToken[live.Token] = live;
            if (live.Info is not null) _byHandle[live.Handle] = live;
        }
    }

    public static ScreenRelay.KeptSession Snapshot(KeptLive l)
    {
        lock (l.Gate)
            return new ScreenRelay.KeptSession(l.Handle, l.Info?.ConnectionId ?? Guid.Empty, l.Info?.ConnectionName ?? "", l.StartedAt, l.DetachedSince, l.Info?.Device ?? "", l.AppSession, l.Info?.Layout, l.Info?.Drive, l.Info?.User ?? "");
    }

    /// <summary>The session a token names, and whether the token is one that was replaced since.</summary>
    public (KeptLive? Live, bool Retired) ByToken(string token)
    {
        lock (_gate)
        {
            _byToken.TryGetValue(token, out var live);
            return (live, live is not null && live.Token != token);
        }
    }

    /// <summary>The token behind a public handle, for its owner and its kind only; unknown, ended, foreign and another kind all give null.</summary>
    public string? TokenOf<T>(Guid owner, string handle) where T : KeptLive
    {
        lock (_gate) return _byHandle.TryGetValue(handle, out var l) && l is T && !l.Ended && l.Owner == owner ? l.Token : null;
    }

    public IReadOnlyList<ScreenRelay.KeptSession> List(Guid owner, Guid connectionId)
    {
        lock (_gate) return [.. _byHandle.Values.Where(l => !l.Ended && l.Owner == owner && l.Info?.ConnectionId == connectionId).Select(Snapshot).OrderBy(k => k.Since)];
    }

    public ScreenRelay.KeptSession? Find(Guid owner, string handle)
    {
        lock (_gate) return _byHandle.TryGetValue(handle, out var l) && !l.Ended && l.Owner == owner ? Snapshot(l) : null;
    }

    public async Task<ScreenRelay.KeptSession?> EndByHandleAsync(Guid owner, string handle)
    {
        KeptLive? live;
        lock (_gate) _byHandle.TryGetValue(handle, out live);
        if (live is null || live.Ended || live.Owner != owner) return null;
        var snapshot = Snapshot(live);
        live.EndedElsewhere = true;
        log.LogInformation("Erhaltene Sitzung von der Person beendet.");
        await EndAsync(live).ConfigureAwait(false);
        return snapshot;
    }

    public async Task<IReadOnlyList<(Guid Owner, ScreenRelay.KeptSession Session)>> EndByAppSessionAsync(Guid appSession)
    {
        if (appSession == Guid.Empty) return [];
        KeptLive[] mine;
        lock (_gate) mine = [.. _byHandle.Values.Where(l => !l.Ended && l.AppSession == appSession)];
        var ended = new List<(Guid, ScreenRelay.KeptSession)>();
        foreach (var live in mine)
        {
            ended.Add((live.Owner, Snapshot(live)));
            await EndAsync(live).ConfigureAwait(false);
        }

        return ended;
    }

    /// <summary>Ends every session of the person, watched or waiting. From this call on none can be taken up again; closing what runs behind them goes on by itself.</summary>
    public void EndByOwner(Guid owner)
    {
        KeptLive[] theirs;
        lock (_gate) theirs = [.. Distinct().Where(l => l.Owner == owner)];
        foreach (var live in theirs) _ = CloseQuietlyAsync(live);
    }

    private async Task CloseQuietlyAsync(KeptLive live)
    {
        try { await EndAsync(live).ConfigureAwait(false); }
        catch (Exception e) when (e is not OutOfMemoryException) { log.LogWarning("A session did not close cleanly: {Type}", e.GetType().Name); }
    }

    // ---- one browser at a time ----

    public enum Claimed { Locked, Superseded, Cancelled, Gone, Overtaken }

    /// <summary>
    /// A browser asks for a session. The claim is put down in one step: who is on it (Attached) and who still waits for the lock (Claim) are both let go, the latest resume always wins. <see cref="Claimed.Locked"/>:
    /// the caller holds the lock and the session waits no more.
    /// </summary>
    public async Task<Claimed> ClaimAsync(KeptLive live, CancellationTokenSource claim, bool viaHandle, CancellationToken ct)
    {
        CancellationTokenSource? previous, waiting;
        lock (live.Gate)
        {
            previous = live.Attached;
            waiting = live.Claim;
            live.Claim = claim;
        }

        live.TakenOver = previous is not null;
        try { previous?.Cancel(); }
        catch (ObjectDisposedException) { /* was done already */ }
        try { waiting?.Cancel(); }
        catch (ObjectDisposedException) { /* was done already */ }
        try
        {
            using var either = CancellationTokenSource.CreateLinkedTokenSource(ct, claim.Token);
            await live.AttachLock.WaitAsync(either.Token).ConfigureAwait(false);
        }
        catch (OperationCanceledException)
        {
            var superseded = claim.IsCancellationRequested && !ct.IsCancellationRequested;
            ReleaseClaim(live, claim);
            return superseded ? Claimed.Superseded : Claimed.Cancelled;
        }

        if (live.Ended)
        {
            ReleaseClaim(live, claim);
            live.AttachLock.Release();
            return Claimed.Gone;
        }

        if (claim.IsCancellationRequested)
        {
            ReleaseClaim(live, claim);
            live.AttachLock.Release();
            return Claimed.Overtaken;          // the lock came, but a newer resume let us go already
        }

        await StopWaitingAsync(live).ConfigureAwait(false);

        // A new token only on a take-over (another browser was on it, or it was taken by the handle); a plain reconnect keeps it, or a phone that lost the answer with the new token on the way would read "taken" next time
        if (previous is not null || waiting is not null || viaHandle) Rotate(live);
        return Claimed.Locked;
    }

    private static void ReleaseClaim(KeptLive live, CancellationTokenSource claim)
    {
        lock (live.Gate)
            if (ReferenceEquals(live.Claim, claim)) live.Claim = null;
    }

    /// <summary>The attachment starts (the lock is held): from now on it is the claim itself. True: a newer resume waits already, give the session on at once.</summary>
    public static bool BeginAttach(KeptLive live, CancellationTokenSource takenAway, CancellationTokenSource? claim)
    {
        var superseded = false;
        lock (live.Gate)
        {
            live.Attached = takenAway;
            if (claim is not null)
            {
                superseded = claim.IsCancellationRequested;
                if (ReferenceEquals(live.Claim, claim)) live.Claim = null;
            }
        }

        live.TakenOver = superseded;
        return superseded;
    }

    public static void EndAttach(KeptLive live, CancellationTokenSource takenAway)
    {
        lock (live.Gate)
            if (ReferenceEquals(live.Attached, takenAway)) live.Attached = null;
    }

    private void Rotate(KeptLive live)
    {
        lock (_gate)
        {
            var old = live.Token;
            live.Retoken();
            _byToken[live.Token] = live;
            live.RetiredTokens.Enqueue(old);
            while (live.RetiredTokens.Count > MaxRetiredTokens)
            {
                var gone = live.RetiredTokens.Dequeue();
                if (_byToken.TryGetValue(gone, out var l) && ReferenceEquals(l, live)) _byToken.Remove(gone);
            }
        }
    }

    // ---- waiting ----

    private async Task StopWaitingAsync(KeptLive live)
    {
        CancellationTokenSource? waiting;
        lock (live.Gate)
        {
            waiting = live.Waiting;
            live.Waiting = null;
            live.Detached = false;
            live.DetachedSince = null;
        }

        if (waiting is not null)
        {
            try { await waiting.CancelAsync().ConfigureAwait(false); }
            catch (ObjectDisposedException) { /* does not matter */ }
        }

        await live.UnparkAsync().ConfigureAwait(false);
        waiting?.Dispose();
    }

    /// <summary>No browser any more: after <paramref name="keepFor"/> (or when the app session is gone) it ends.</summary>
    public void Detach(KeptLive live, TimeSpan keepFor, string reason, long connectedSeconds)
    {
        var waiting = new CancellationTokenSource();
        lock (live.Gate)
        {
            live.Detached = true;
            live.DetachedSince = Now;
            live.Waiting = waiting;
            live.Park(waiting.Token);
        }

        // the reason tells a phone on a changing network ("line cut") from a browser that closed itself and from a newer connection
        log.LogInformation("Browser weg nach {Connected} s ({Reason}): die Sitzung bleibt {Seconds} s erhalten.", connectedSeconds, reason, (int)keepFor.TotalSeconds);
        _ = ExpireAsync(live, keepFor, waiting.Token);
        _ = EnforceUnwatchedCapAsync(live.Owner);
    }

    private async Task ExpireAsync(KeptLive live, TimeSpan keepFor, CancellationToken ct)
    {
        try
        {
            var until = Environment.TickCount64 + (long)keepFor.TotalMilliseconds;
            while (true)
            {
                var left = until - Environment.TickCount64;
                if (left <= 0)
                {
                    log.LogInformation("Wartende Sitzung abgelaufen, wird beendet.");
                    break;
                }

                await Task.Delay((int)Math.Min(left, WaitCheck.TotalMilliseconds), ct).ConfigureAwait(false);
                if (Environment.TickCount64 < until && !await live.Alive(ct).ConfigureAwait(false))
                {
                    log.LogInformation("Wartende Sitzung: die App-Sitzung ist beendet, die Sitzung wird beendet.");
                    break;
                }
            }
        }
        catch (OperationCanceledException)
        {
            return;                // a browser is back, or the session ends elsewhere
        }
        catch (Exception e) when (e is not OutOfMemoryException)
        {
            log.LogDebug("Wartende Sitzung: {Type} {Message}", e.GetType().Name, e.Message);
        }

        await EndAsync(live).ConfigureAwait(false);
    }

    // ---- room: waiting sessions do not push out new ones, the other way round (oldest first) ----

    /// <summary>Ends the longest waiting session of this person (reason "limit"); false when none waits.</summary>
    public async Task<bool> EvictOldestWaitingAsync(Guid owner)
    {
        KeptLive? oldest;
        lock (_gate) oldest = Distinct().Where(l => !l.Ended && l.Detached && l.Owner == owner).OrderBy(l => l.DetachedSince ?? l.StartedAt).FirstOrDefault();
        if (oldest is null) return false;
        var snapshot = Snapshot(oldest);
        log.LogInformation("Wartende Sitzung beendet, um Platz zu schaffen (Obergrenze).");
        await EndAsync(oldest).ConfigureAwait(false);
        if (Ended is { } hook)
        {
            try { await hook(snapshot, "limit").ConfigureAwait(false); }
            catch (Exception e) when (e is not OutOfMemoryException) { log.LogDebug("Verlauf: {Type}", e.GetType().Name); }
        }

        return true;
    }

    private async Task EnforceUnwatchedCapAsync(Guid owner)
    {
        try
        {
            while (true)
            {
                int waiting;
                lock (_gate) waiting = Distinct().Count(l => !l.Ended && l.Detached && l.Owner == owner);
                if (waiting <= MaxUnwatchedPerUser || !await EvictOldestWaitingAsync(owner).ConfigureAwait(false)) return;
            }
        }
        catch (Exception e) when (e is not OutOfMemoryException)
        {
            log.LogDebug("Obergrenze der wartenden Sitzungen: {Type} {Message}", e.GetType().Name, e.Message);
        }
    }

    /// <summary>A place within the person's limit; when it is full the oldest waiting session ends first.</summary>
    public async Task<SessionLease?> OpenLeaseAsync(SessionRegistry registry, Guid owner, string? slot, Action onReplaced)
    {
        var lease = registry.TryOpen(owner, slot, onReplaced);
        while (lease is null && await EvictOldestWaitingAsync(owner).ConfigureAwait(false)) lease = registry.TryOpen(owner, slot, onReplaced);
        return lease;
    }

    public async Task EndAsync(KeptLive live)
    {
        lock (live.Gate)
        {
            if (live.Ended) return;
            live.Ended = true;
        }

        lock (_gate)
        {
            foreach (var t in live.RetiredTokens.Append(live.Token))
                if (_byToken.TryGetValue(t, out var current) && ReferenceEquals(current, live)) _byToken.Remove(t);
            if (_byHandle.TryGetValue(live.Handle, out var byHandle) && ReferenceEquals(byHandle, live)) _byHandle.Remove(live.Handle);
        }

        try { await live.Stop.CancelAsync().ConfigureAwait(false); }
        catch (ObjectDisposedException) { /* does not matter */ }
        CancellationTokenSource? waiting;
        lock (live.Gate)
        {
            waiting = live.Waiting;
            live.Waiting = null;
        }

        try { waiting?.Cancel(); }
        catch (ObjectDisposedException) { /* does not matter */ }
        await live.CloseAsync().ConfigureAwait(false);
    }

    /// <summary>The server goes down: everything stops.</summary>
    public void StopAll()
    {
        foreach (var live in All<KeptLive>())
        {
            try { live.Stop.Cancel(); }
            catch (ObjectDisposedException) { /* does not matter */ }
        }
    }
}

using System.Buffers.Binary;
using System.Text.Json;
using System.Threading.Channels;
using System.Net.WebSockets;
using System.Text;
using Microsoft.Extensions.Logging;

namespace Remote.Integrations.Ssh;

/// <summary>
/// Verbindet einen Browser-WebSocket mit einer <see cref="ISshSession"/> (Protokoll: <see cref="SshProtocol"/>). Pro Slot (Benutzer, Verbindung,
/// Sitzung des Browsers) ist nur ein WebSocket offen: ein neuer loest den alten ab (zum Beispiel nach einem Verbindungsabbruch auf dem Handy,
/// dann endet die alte Shell auf dem Ziel gleich mit). Mehrere Sitzungen zum selben Ziel haben verschiedene Slots. Die Obergrenze pro Benutzer
/// steckt in der <see cref="SessionRegistry"/>, dazu eine globale. Wie bei den anderen Verbindungen endet die Sitzung mit der Anmeldung der App
/// (Pruefung alle 60 s).
/// Eine gewoehnliche Shell (ohne tmux) lebt, wenn das Erhalten eingeschaltet ist, ohne Browser weiter (docs/SESSION-KEEP.md): ihre Ausgabe steht in einem begrenzten Ring, ein neuer Browser haengt sich an.
/// </summary>
public sealed class SshRelay(ILogger<SshRelay> log, Func<ISshSession>? factory = null, int maxSessions = 32, SessionRegistry? registry = null, TimeSpan? linkDeadAfter = null, KeptSessions? kept = null)
{
    public static readonly TimeSpan SessionCheck = TimeSpan.FromSeconds(15);
    public static readonly TimeSpan ProbeTimeout = TimeSpan.FromSeconds(5);
    /// <summary>So lange darf die Pumpe nach einem gescheiterten Schreiben noch die letzte Ausgabe der Shell senden</summary>
    public static readonly TimeSpan DrainTimeout = TimeSpan.FromSeconds(2);
    public static readonly TimeSpan HoldTimeout = TimeSpan.FromSeconds(3);          // how long the end waits for a send that runs (a browser that reads nothing holds it)

    /// <summary>Whether a file may be put on the host over a terminal session (the setting; read when a session opens, SessionSettings).</summary>
    public volatile bool UploadEnabled;

    private readonly Func<ISshSession> _factory = factory ?? (() => new SshNetSession());
    private readonly SemaphoreSlim _slots = new(maxSessions);
    private readonly SessionRegistry _sessions = registry ?? new SessionRegistry();
    private readonly System.Collections.Concurrent.ConcurrentDictionary<ISshSession, (Guid Owner, Guid Connection)> _live = new();
    private readonly KeptSessions _list = kept ?? new KeptSessions(log);          // without one (tests) nothing is kept

    /// <summary>How long a resumed shell is given before the second size that makes a full-screen program draw again.</summary>
    private static readonly TimeSpan NudgeGap = TimeSpan.FromMilliseconds(120);

    /// <summary>An open terminal of the person to this connection, for a short command beside its shell (the load of the machine); null when none is open.</summary>
    public ISshSession? LiveOf(Guid owner, Guid connection) => connection == Guid.Empty ? null : _live.FirstOrDefault(p => p.Value == (owner, connection)).Key;

    /// <summary>Whether the person has any terminal open.</summary>
    public bool HasLive(Guid owner) => _live.Any(p => p.Value.Owner == owner);

    /// <param name="target">The new session; null when a kept one is asked for (<paramref name="resume"/> or <paramref name="takeHandle"/>).</param>
    /// <param name="owner">The person at the door (a kept session is only theirs); for a new one the target's.</param>
    /// <param name="appSession">The app session (cookie) of this socket: the kept shell ends when it is signed out.</param>
    public async Task RunAsync(WebSocket ws, SshTarget? target, Func<CancellationToken, Task<bool>> sessionAlive, CancellationToken ct, TimeSpan? sessionCheck = null, Func<CancellationToken, Task<bool>>? uploadAllowed = null, Action<TransferRecord>? transferLog = null,
        Guid? owner = null, Guid appSession = default, string? resume = null, string? takeHandle = null)
    {
        try
        {
            var who = owner ?? target?.Owner ?? Guid.Empty;
            var attach = new Attach(ws, sessionAlive, sessionCheck ?? SessionCheck, uploadAllowed, transferLog);
            if (!string.IsNullOrEmpty(takeHandle)) await ResumeAsync(attach, who, _list.TokenOf<Live>(who, takeHandle) ?? "-", viaHandle: true, appSession, ct).ConfigureAwait(false);
            else if (!string.IsNullOrEmpty(resume)) await ResumeAsync(attach, who, resume, viaHandle: false, appSession, ct).ConfigureAwait(false);
            else if (target is null) await FinishAsync(ws, Gone(), ct).ConfigureAwait(false);
            else await StartAsync(attach, target, appSession, ct).ConfigureAwait(false);
        }
        finally
        {
            await CloseAsync(ws).ConfigureAwait(false);
        }
    }

    private static byte[] Gone() => SshProtocol.End(SshProtocol.EndGone, "Diese Sitzung gibt es nicht mehr.");
    private static byte[] Taken() => SshProtocol.End(SshProtocol.EndTaken, "Die Sitzung wurde in einem anderen Fenster oder auf einem anderen Gerät übernommen.");

    private sealed record Attach(WebSocket Ws, Func<CancellationToken, Task<bool>> Alive, TimeSpan Check, Func<CancellationToken, Task<bool>>? UploadAllowed, Action<TransferRecord>? TransferLog);

    /// <summary>Where the output goes while a browser is on the session.</summary>
    private sealed record Sink(WebSocket Ws, Flow Flow, CancellationToken Token);

    /// <summary>A shell and what keeps it: the pump reads it all the time, into the ring and to the browser if there is one.</summary>
    private sealed class Live : KeptLive
    {
        public required ISshSession Session;
        public required SshTarget Target;
        public required long Started;
        public required Func<Live, Task> Ends;
        public SshHostKey Key = null!;
        public SshStartPlan? Plan;
        public Task Run = Task.CompletedTask;
        public readonly TerminalRing Ring = new();
        public readonly Lock Output = new();            // the ring and the sink together: a chunk goes to the ring and to exactly the browser that did not get it with the replay
        public Sink? Sink;
        public int Cols, Rows;
        public readonly SemaphoreSlim WriteLock = new(1, 1);          // one writer per session: keys come one after the other; not disposed, a late write must not fail on a disposed lock

        protected internal override Task CloseAsync() => Ends(this);
    }

    private async Task StartAsync(Attach a, SshTarget target, Guid appSession, CancellationToken ct)
    {
        var ws = a.Ws;
        if (!await _slots.WaitAsync(0, ct).ConfigureAwait(false) && !(await _list.EvictOldestWaitingAsync(target.Owner).ConfigureAwait(false) && await _slots.WaitAsync(0, ct).ConfigureAwait(false)))
        {
            await FinishAsync(ws, SshProtocol.End(SshProtocol.ErrorBusy, "Der Server ist gerade ausgelastet."), ct).ConfigureAwait(false);
            return;
        }

        Live? live = null;
        SessionLease? lease = null;
        ISshSession? session = null;
        var stop = new CancellationTokenSource();
        try
        {
            lease = await _list.OpenLeaseAsync(_sessions, target.Owner, target.Slot, () => stop.Cancel()).ConfigureAwait(false);
            if (lease is null)
            {
                await FinishAsync(ws, SshProtocol.End(SessionRegistry.TooManyStatus, _sessions.LimitMessage), ct).ConfigureAwait(false);
                return;
            }

            session = _factory();
            var decision = HostKeyDecision.Known;
            // the browser leaving ends only the start: the kept shell has its own token (stop)
            using var starting = CancellationTokenSource.CreateLinkedTokenSource(ct, stop.Token);
            try
            {
                await session.ConnectAsync(target.Options, key =>
                {
                    decision = HostKeyPolicy.Decide(target.StoredHostKey, target.AcceptHostKey, key);
                    return decision != HostKeyDecision.Changed;
                }, starting.Token).ConfigureAwait(false);
            }
            catch (SshException e)
            {
                log.LogInformation("SSH-Verbindung fehlgeschlagen: {Failure}", e.Failure);
                await FinishAsync(ws, FailureMessage(e, session, target), ct).ConfigureAwait(false);
                return;
            }
            catch (OperationCanceledException)
            {
                if (lease.Replaced) await FinishAsync(ws, Taken(), ct).ConfigureAwait(false);
                return;                                                  // sonst: Browser weg, bevor die Verbindung stand
            }

            var key = session.PresentedHostKey!;
            if (decision is HostKeyDecision.FirstUse or HostKeyDecision.AcceptedChange)
            {
                // Erst nach erfolgreicher Anmeldung merken: ein Ziel, bei dem das Passwort nicht passt, wird nicht festgeschrieben
                try { await target.SaveHostKey(key.Id, ct).ConfigureAwait(false); }
                catch (Exception e) when (e is not OperationCanceledException) { log.LogWarning("Host-Schlüssel konnte nicht gespeichert werden: {Type}", e.GetType().Name); }
                log.LogInformation("SSH-Host-Schlüssel {Decision} ({Algorithm})", decision == HostKeyDecision.FirstUse ? "gemerkt" : "ersetzt (vom Benutzer bestätigt)", key.Algorithm);
            }

            SshStartPlan? plan;
            try { plan = await StartProgramAsync(session, target, starting.Token).ConfigureAwait(false); }
            catch (OperationCanceledException) { if (lease.Replaced) await FinishAsync(ws, Taken(), ct).ConfigureAwait(false); return; }

            live = new Live
            {
                Owner = target.Owner, Stop = stop, Lease = lease, Session = session, Target = target, Started = Environment.TickCount64, StartedAt = _list.Now,
                Ends = EndedAsync, Key = key, Plan = plan, AppSession = appSession, Alive = a.Alive, Info = target.Info, Cols = target.Options.Cols, Rows = target.Options.Rows,
            };
            _live[session] = (target.Owner, target.ConnectionId);
            // tmux keeps its work on the target itself and attaches anew: nothing to keep here
            var keep = _list.Keep is not null && plan?.Tmux != true;
            await live.AttachLock.WaitAsync(CancellationToken.None).ConfigureAwait(false);          // nobody attaches before this browser is on it (ServeAsync lets go)
            if (keep) _list.Add(live);
            log.LogInformation("SSH-Verbindung offen");
            var ready = SshProtocol.Ready(decision switch { HostKeyDecision.FirstUse => "new", HostKeyDecision.AcceptedChange => "changed-accepted", _ => "known" }, key.Fingerprint, plan);
            await ServeAsync(a, live, ready, keep, resumed: false, claim: null, ct).ConfigureAwait(false);
        }
        finally
        {
            if (live is null)
            {
                if (session is not null) await session.DisposeAsync().ConfigureAwait(false);
                lease?.Dispose();
                stop.Dispose();
                _slots.Release();          // sonst gibt die Sitzung ihren Platz beim Ende selbst zurueck (EndedAsync)
            }
        }
    }

    private async Task ResumeAsync(Attach a, Guid owner, string token, bool viaHandle, Guid appSession, CancellationToken ct)
    {
        var (found, retired) = _list.ByToken(token);
        var live = found as Live;          // a picture's token is unknown here, like a foreign one
        // a replaced token (another device took the shell since): never taken back silently, only by the handle with a question
        if (retired && live is { Ended: false } && live.Owner == owner)
        {
            await FinishAsync(a.Ws, Taken(), ct).ConfigureAwait(false);
            return;
        }

        if (live is null || live.Ended || live.Owner != owner)
        {
            log.LogInformation("Wiederaufnahme abgelehnt (unbekannt, abgelaufen oder fremd).");
            await FinishAsync(a.Ws, Gone(), ct).ConfigureAwait(false);
            return;
        }

        live.Alive = a.Alive;
        if (appSession != Guid.Empty) live.AppSession = appSession;
        using var claim = new CancellationTokenSource();
        switch (await _list.ClaimAsync(live, claim, viaHandle, ct).ConfigureAwait(false))
        {
            case KeptSessions.Claimed.Cancelled: return;
            case KeptSessions.Claimed.Superseded or KeptSessions.Claimed.Overtaken: await FinishAsync(a.Ws, Taken(), ct).ConfigureAwait(false); return;
            case KeptSessions.Claimed.Gone: await FinishAsync(a.Ws, Gone(), ct).ConfigureAwait(false); return;
        }

        log.LogInformation("Terminal wieder aufgenommen nach {Seconds} s", (Environment.TickCount64 - live.Started) / 1000);
        var plan = live.Plan is { } p ? p with { Notices = [] } : null;          // what was missing on the target was said the first time
        await ServeAsync(a, live, SshProtocol.Ready("known", live.Key.Fingerprint, plan), kept: true, resumed: true, claim, ct).ConfigureAwait(false);
    }

    private enum Outcome { BrowserGone, Ends }

    /// <summary>One browser on the shell. The caller holds the lock of the session; it is let go here.</summary>
    private async Task ServeAsync(Attach a, Live live, byte[] ready, bool kept, bool resumed, CancellationTokenSource? claim, CancellationToken ct)
    {
        var ws = a.Ws;
        using var attach = CancellationTokenSource.CreateLinkedTokenSource(ct);
        using var takenAway = new CancellationTokenSource();          // another browser takes the shell: the old one is told, then let go
        if (KeptSessions.BeginAttach(live, takenAway, claim)) takenAway.Cancel();
        var flow = new Flow();
        var sink = new Sink(ws, flow, attach.Token);
        var outcome = Outcome.BrowserGone;
        var attachedAt = Environment.TickCount64;
        var gone = "unbekannt";
        FileReceiver? files = null;
        try
        {
            try
            {
                // the send of this browser is held until it has Ready and what was kept, so nothing that comes meanwhile overtakes it
                await flow.HoldAsync(HoldTimeout).ConfigureAwait(false);
                byte[] replay;
                lock (live.Output)
                {
                    replay = resumed ? live.Ring.Snapshot() : [];
                    live.Sink = sink;
                }

                if (!resumed) live.Run = PumpAsync(live);
                await ws.SendAsync(ready, WebSocketMessageType.Binary, true, ct).ConfigureAwait(false);
                if (kept && _list.Keep is { } keepFor)
                    await ws.SendAsync(SshProtocol.Session(live.Token, (int)keepFor.TotalSeconds, live.Handle), WebSocketMessageType.Binary, true, ct).ConfigureAwait(false);
                if (replay.Length > 0) await ws.SendAsync(SshProtocol.Replay(replay), WebSocketMessageType.Binary, true, ct).ConfigureAwait(false);
                Array.Clear(replay);
                flow.Free();

                async Task WriteAsync(ReadOnlyMemory<byte> data, CancellationToken token)
                {
                    using var both = CancellationTokenSource.CreateLinkedTokenSource(token, live.Stop.Token);
                    await live.WriteLock.WaitAsync(both.Token).ConfigureAwait(false);
                    try { await live.Session.WriteAsync(data, both.Token).ConfigureAwait(false); }
                    finally { live.WriteLock.Release(); }
                }
                // Lebenszeichen (siehe LinkWatch): ein neuer Browser pingt; kommt von ihm nichts mehr, ist die Leitung halbtot und wird geschlossen
                var link = new LinkWatch(null, linkDeadAfter);
                var redraw = resumed;
                async Task ResizeAsync(int cols, int rows)
                {
                    // the same size again tells a full-screen program nothing: one row less first, so it draws itself anew
                    if (redraw && cols == live.Cols && rows == live.Rows)
                    {
                        live.Session.Resize(cols, rows > 1 ? rows - 1 : rows + 1);
                        await Task.Delay(NudgeGap, attach.Token).ConfigureAwait(false);
                    }
                    redraw = false;
                    live.Cols = cols; live.Rows = rows;
                    live.Session.Resize(cols, rows);
                }

                files = new FileReceiver(live.Session, flow, ws, UploadEnabled, a.UploadAllowed, a.TransferLog is { } note ? r => note(r with { ConnectionId = live.Target.ConnectionId }) : null);
                var receive = ReceiveFromBrowserAsync(ws, ResizeAsync, flow, link, WriteAsync, files, attach.Token);
                var watch = WatchAsync(a.Alive, a.Check, attach.Token);
                var silent = link.WaitDeadAsync(attach.Token);
                var taken = Task.Delay(Timeout.Infinite, takenAway.Token);
                var first = await Task.WhenAny(live.Run, receive, watch, silent, taken).ConfigureAwait(false);
                // Die Shell endet oft genau, waehrend eine Taste des Browsers noch geschrieben wird (Strg+D): das Schreiben scheitert, die Empfangsschleife endet vor der Pumpe,
                // und die Pumpe haette die letzte Ausgabe der Shell und das Ende noch zu senden. Sie wird nicht abgebrochen, sondern darf kurz leeren.
                if (first == receive && receive.IsFaulted && !ct.IsCancellationRequested && !live.Lease.Replaced)
                {
                    log.LogInformation("SSH-Ende: Schreiben in die Shell scheiterte ({Type}), die Ausgabe wird noch geleert", receive.Exception?.GetBaseException().GetType().Name);
                    await Task.WhenAny(live.Run, Task.Delay(DrainTimeout, ct)).ConfigureAwait(false);
                    if (live.Run.IsCompleted) first = live.Run;
                }

                byte[]? last = null;
                if (first == silent && silent.IsCompletedSuccessfully)
                {
                    gone = $"Leitung still: seit {link.SilentMs / 1000} s kein Lebenszeichen";
                    log.LogInformation("SSH-Verbindung: Leitung still, seit {Seconds} s kein Lebenszeichen vom Browser", link.SilentMs / 1000);
                    ws.Abort();
                }
                else if (live.Lease.Replaced) { outcome = Outcome.Ends; last = Taken(); }
                else if (takenAway.IsCancellationRequested && !ct.IsCancellationRequested) { last = Taken(); gone = "von einem anderen Browser genommen"; if (!kept) outcome = Outcome.Ends; }
                else if (first == live.Run && !ct.IsCancellationRequested) { outcome = Outcome.Ends; last = live.EndedElsewhere ? SshProtocol.End(SshProtocol.EndShellClosed, "Die Sitzung wurde auf einem anderen Gerät beendet.") : SshProtocol.End(SshProtocol.EndShellClosed, "Die Sitzung wurde beendet."); }
                else if (first == watch && watch.IsCompletedSuccessfully) { outcome = Outcome.Ends; last = SshProtocol.End(SshProtocol.EndSessionExpired, "Die Sitzung der App ist abgelaufen."); }
                else if (first == receive && receive.IsCompletedSuccessfully && receive.Result) outcome = Outcome.Ends;          // the person ended it
                else gone = first == receive ? "Browser schloss" : "Sitzung";

                // Zuerst sagen, warum es endet (ein abgebrochenes Senden reisst den WebSocket ein), dann die Schleifen beenden. Vorher darf ein laufendes Senden fertig werden
                // und kein neues beginnt
                await flow.HoldAsync(HoldTimeout).ConfigureAwait(false);
                if (last is not null) await FinishAsync(ws, last, ct).ConfigureAwait(false);
                Leave(live, sink);
                if (last is not null)
                {
                    await CloseAsync(ws, receive).ConfigureAwait(false);
                }

                await attach.CancelAsync().ConfigureAwait(false);
                foreach (var task in new[] { receive, watch, silent })
                {
                    try { await task.ConfigureAwait(false); }
                    catch (Exception e)       // die Schleifen werden beendet: was sie beim Abbau werfen (auch ein Fehler der Shell, SshException), ist hier kein Grund, die Sitzung abzureissen
                    {
                        log.LogDebug("SSH-Ende: {Type}", e.GetType().Name);
                    }
                }
            }
            catch (Exception e) when (e is OperationCanceledException or WebSocketException or ObjectDisposedException or IOException or InvalidOperationException)
            {
                gone = $"Leitung abgerissen ({e.GetType().Name})";
                await attach.CancelAsync().ConfigureAwait(false);
            }

            Leave(live, sink);
            files?.Abort();                  // an upload that runs ends with this browser: its SFTP write must not wait for chunks that never come
            if (outcome == Outcome.BrowserGone && kept && _list.Keep is { } waitFor && !live.Run.IsCompleted && !live.Ended)
            {
                _list.Detach(live, waitFor, gone, (Environment.TickCount64 - attachedAt) / 1000);
            }
            else
            {
                await _list.EndAsync(live).ConfigureAwait(false);
            }
        }
        finally
        {
            Leave(live, sink);
            files?.Abort();
            KeptSessions.EndAttach(live, takenAway);
            live.AttachLock.Release();
        }
    }

    private static void Leave(Live live, Sink sink)
    {
        lock (live.Output)
            if (ReferenceEquals(live.Sink, sink)) live.Sink = null;
        sink.Flow.Resume();          // a browser that asked to pause and went away must not hold the shell
    }

    /// <summary>The shell is read for as long as it lives, never held up by a browser that is not there.</summary>
    private async Task PumpAsync(Live live)
    {
        await Task.Yield();
        var stop = live.Stop.Token;
        var buffer = new byte[1 + 16 * 1024];
        buffer[0] = SshProtocol.FromShellData;
        try
        {
            while (true)
            {
                // Pause des Browsers: nicht weiterlesen, solange er dran ist
                Sink? paused;
                lock (live.Output) paused = live.Sink;
                if (paused is not null)
                {
                    try
                    {
                        using var either = CancellationTokenSource.CreateLinkedTokenSource(paused.Token, stop);
                        await paused.Flow.WaitAsync(either.Token).ConfigureAwait(false);
                    }
                    catch (Exception e) when (e is OperationCanceledException or ObjectDisposedException) { stop.ThrowIfCancellationRequested(); }
                }

                var n = await live.Session.ReadAsync(buffer.AsMemory(1), stop).ConfigureAwait(false);
                if (n == 0) break;
                Sink? to;
                lock (live.Output)
                {
                    live.Ring.Append(buffer.AsSpan(1, n));
                    to = live.Sink;
                }

                if (to is null) continue;
                try { await to.Flow.SendAsync(to.Ws, buffer.AsMemory(0, 1 + n), to.Token).ConfigureAwait(false); }
                catch (Exception e) when (e is OperationCanceledException or WebSocketException or ObjectDisposedException or InvalidOperationException or IOException) { stop.ThrowIfCancellationRequested(); }          // that browser is gone; the ring has it
            }
        }
        catch (Exception e) when (e is not OutOfMemoryException)
        {
            log.LogDebug("SSH-Ausgabe: {Type}", e.GetType().Name);
        }
        finally { Array.Clear(buffer); }

        // the shell ended while nobody was looking: nobody else would clear up
        if (live.Detached)
        {
            log.LogInformation("Wartende Sitzung: die Shell ist beendet.");
            _ = _list.EndAsync(live);
        }
    }

    private async Task EndedAsync(Live live)
    {
        try { await live.Run.ConfigureAwait(false); }
        catch (Exception e) when (e is not OutOfMemoryException) { log.LogDebug("SSH-Ende: {Type}", e.GetType().Name); }
        _live.TryRemove(live.Session, out _);
        lock (live.Output) live.Ring.Clear();
        try { await live.Session.DisposeAsync().ConfigureAwait(false); }
        catch (Exception e) when (e is not OutOfMemoryException) { log.LogDebug("SSH-Ende: {Type}", e.GetType().Name); }
        log.LogInformation("SSH-Verbindung beendet nach {Seconds} s{Replaced}", (Environment.TickCount64 - live.Started) / 1000, live.Lease.Replaced ? " (von einer neuen Verbindung abgelöst)" : "");
        live.Lease.Dispose();
        live.Stop.Dispose();
        _slots.Release();
    }

    /// <summary>
    /// Programm-Sitzung (docs/CLI-SESSIONS.md): pruefen, ob Programm, Verzeichnis und tmux auf dem Ziel da sind (kurzer Exec-Kanal, hoechstens <see cref="ProbeTimeout"/>), dann die
    /// Startzeile in die Shell schreiben. Die Ausgabe der Shell wartet im Kanal, bis die Pumpe startet. Ohne Programm (gewoehnliche Shell) geschieht nichts. Die Zeile
    /// enthaelt unter Umstaenden den eigenen Befehl des Besitzers: sie wird nicht geloggt.
    /// </summary>
    private async Task<SshStartPlan?> StartProgramAsync(ISshSession session, SshTarget target, CancellationToken ct)
    {
        var launch = target.Launch;
        if (launch is null || launch.IsPlain) return null;
        SshProbe? probe = null;
        try { probe = SshLaunchRules.ParseProbe(await session.ExecAsync(SshLaunchRules.ProbeCommand(launch), ProbeTimeout, ct).ConfigureAwait(false)); }
        catch (Exception e) when (e is not OperationCanceledException) { /* keine Pruefung moeglich: Plan faellt auf die Shell zurueck */ }
        var plan = SshLaunchRules.Plan(launch, target.ConnectionName, target.ConnectionId, probe, target.Tab);
        if (plan.Line is not null) await session.WriteAsync(Encoding.UTF8.GetBytes(plan.Line), ct).ConfigureAwait(false);
        log.LogInformation("Programm-Sitzung: {Program}{Tmux}{Notice}", plan.Program, plan.Tmux ? " (tmux)" : "", plan.Notices.Count > 0 ? " Hinweis: " + plan.NoticeText : "");
        return plan;
    }

    private static byte[] FailureMessage(SshException e, ISshSession session, SshTarget target) => e.Failure switch
    {
        SshFailure.HostKeyRejected => SshProtocol.End(SshProtocol.ErrorHostKeyChanged,
            "Der Schlüssel des Ziels hat sich geändert. Das kann ein Angriff sein oder ein neu aufgesetzter Rechner.", session.PresentedHostKey?.Id, target.StoredHostKey),
        SshFailure.LogonFailed => SshProtocol.End(SshProtocol.ErrorLogonFailed, "Anmeldung am Ziel abgelehnt. Bitte Benutzername und Passwort prüfen."),
        SshFailure.OwnNetwork => SshProtocol.End(SshProtocol.ErrorOwnNetwork, RemoteOutbound.OwnNetworkText),
        SshFailure.NotAllowed => SshProtocol.End(SshProtocol.ErrorNotAllowed, RemoteOutbound.NotAllowedText),
        SshFailure.Timeout => SshProtocol.End(SshProtocol.ErrorTimeout, "Das Ziel antwortet nicht (Zeitüberschreitung)."),
        SshFailure.Unreachable => SshProtocol.End(SshProtocol.ErrorUnreachable, "Das Ziel ist nicht erreichbar."),
        _ => SshProtocol.End(SshProtocol.ErrorConnectFailed, "Die Verbindung zum Ziel ist fehlgeschlagen."),
    };

    /// <summary>Browser -> Shell. Ungueltige Nachrichten beenden die Verbindung (so etwas schickt unsere Seite nicht).</summary>
    private static async Task<bool> ReceiveFromBrowserAsync(WebSocket ws, Func<int, int, Task> resize, Flow flow, LinkWatch link, Func<ReadOnlyMemory<byte>, CancellationToken, Task> write, FileReceiver files, CancellationToken ct)
    {
        var buffer = new byte[SshProtocol.MaxClientMessage + 1];
        while (!ct.IsCancellationRequested)
        {
            var used = 0;
            ValueWebSocketReceiveResult r;
            do
            {
                if (used == buffer.Length)
                {
                    await ws.CloseOutputAsync(WebSocketCloseStatus.MessageTooBig, "zu lang", CancellationToken.None).ConfigureAwait(false);
                    return false;
                }
                r = await ws.ReceiveAsync(buffer.AsMemory(used), ct).ConfigureAwait(false);
                link.Heard();
                if (r.MessageType == WebSocketMessageType.Close) return false;
                used += r.Count;
            }
            while (!r.EndOfMessage);

            if (r.MessageType != WebSocketMessageType.Binary || used == 0 || used > SshProtocol.MaxClientMessage)
            {
                await ws.CloseOutputAsync(WebSocketCloseStatus.PolicyViolation, "ungültig", CancellationToken.None).ConfigureAwait(false);
                return false;
            }

            switch (buffer[0])
            {
                case SshProtocol.ToShellEnd when used == 1:
                    return true;
                case SshProtocol.ToShellData when used > 1:
                    await write(buffer.AsMemory(1, used - 1), ct).ConfigureAwait(false);
                    break;
                case SshProtocol.ToShellResize when SshProtocol.TryReadResize(buffer.AsSpan(0, used), out var cols, out var rows):
                    await resize(cols, rows).ConfigureAwait(false);
                    break;
                case SshProtocol.ToShellPing:
                    // Ein neuer Browser haengt die Nummer an und erwartet sie zurueck; ein Ping ohne Nummer (alt) wird nur gezaehlt
                    if (used >= 5)
                    {
                        link.MarkCapable();
                        try { await flow.SendAsync(ws, SshProtocol.Pong(buffer.AsSpan(1, 4)), ct).ConfigureAwait(false); }
                        catch (Exception e) when (e is WebSocketException or ObjectDisposedException or InvalidOperationException) { /* die Leitung endet ohnehin */ }
                    }

                    break;
                case SshProtocol.ToShellFileBegin when used > 1:
                    await files.BeginAsync(buffer.AsMemory(1, used - 1), ct).ConfigureAwait(false);
                    break;
                case SshProtocol.ToShellFileChunk when used > 5:
                    await files.ChunkAsync(buffer.AsMemory(0, used), ct).ConfigureAwait(false);
                    break;
                case SshProtocol.ToShellFileEnd when used == 5:
                    await files.EndAsync(BinaryPrimitives.ReadInt32BigEndian(buffer.AsSpan(1, 4)), ct).ConfigureAwait(false);
                    break;
                case SshProtocol.ToShellFileCancel when used == 5:
                    files.Cancel(BinaryPrimitives.ReadInt32BigEndian(buffer.AsSpan(1, 4)));
                    break;
                case SshProtocol.ToShellBackground when used >= 2:
                    link.SetRelaxed(buffer[1] != 0);
                    break;
                case SshProtocol.ToShellPause:
                    flow.Pause();
                    break;
                case SshProtocol.ToShellResume:
                    flow.Resume();
                    break;
                default:
                    await ws.CloseOutputAsync(WebSocketCloseStatus.PolicyViolation, "ungültig", CancellationToken.None).ConfigureAwait(false);
                    return false;
            }
        }

        return false;
    }

    /// <summary>
    /// One file at a time from the browser to the host: begin checks and starts the SFTP write on a task, the chunks go through a small channel (back pressure: the receive loop waits when the SFTP write is slow),
    /// end closes the channel and the result goes back as message 6. The browser sends one begin and waits for its result before the next file. <c>allowed</c>: asked at every begin whether writing is still switched on (null: not asked).
    /// </summary>
    internal sealed class FileReceiver(ISshSession session, Flow flow, WebSocket ws, bool enabled, Func<CancellationToken, Task<bool>>? allowed = null, Action<TransferRecord>? log = null)
    {
        private int _id = -1;                       // the id of the running upload, for the chunks; not the busy state
        private volatile bool _busy;                // an upload runs: from begin until its task has ended
        private long _size, _got;
        private Channel<byte[]>? _channel;
        private CancellationTokenSource? _cts;

        /// <summary>One line for the audit of the transfers (a file that went up: files 1; one that did not: 0), never the name or the path.</summary>
        private void Log(int files, long bytes, string result) => log?.Invoke(new TransferRecord(TransferDirection.Up, Guid.Empty, files, Math.Max(0, bytes), result, "sftp"));

        private readonly RefusalThrottle _refusals = new();

        /// <summary>A refused begin is written at most once a minute per socket, with the count (a client must not fill the history).</summary>
        private void LogRefused(long bytes, string result)
        {
            if (log is not null && _refusals.Take(new TransferRecord(TransferDirection.Up, Guid.Empty, 0, Math.Max(0, bytes), result, "sftp"), Environment.TickCount64) is { } record) log(record);
        }

        /// <summary>The question can fail (database): that is "off", the terminal goes on.</summary>
        private static async Task<bool> AllowedAsync(Func<CancellationToken, Task<bool>> allowed, CancellationToken ct)
        {
            try { return await allowed(ct).ConfigureAwait(false); }
            catch (OperationCanceledException) when (ct.IsCancellationRequested) { throw; }
            catch (Exception) { return false; }
        }

        public async Task BeginAsync(ReadOnlyMemory<byte> json, CancellationToken ct)
        {
            int id; string dir, name; long size; bool overwrite;
            try
            {
                using var doc = JsonDocument.Parse(json);
                var o = doc.RootElement;
                id = o.GetProperty("id").GetInt32(); size = o.GetProperty("size").GetInt64();
                dir = o.TryGetProperty("dir", out var d) ? d.GetString() ?? "" : "";
                name = o.GetProperty("name").GetString() ?? "";
                overwrite = o.TryGetProperty("overwrite", out var w) && w.ValueKind == JsonValueKind.True;
            }
            catch (Exception e) when (e is JsonException or KeyNotFoundException or InvalidOperationException or FormatException) { return; }
            var on = enabled && (allowed is null || await AllowedAsync(allowed, ct).ConfigureAwait(false));
            string? fail = !on ? SshUploadRules.Off : id < 0 ? SshUploadRules.Failed : _busy ? SshUploadRules.Busy : !SshUploadRules.ValidName(name) ? SshUploadRules.BadName : !SshUploadRules.ValidDir(dir) ? SshUploadRules.BadDir
                : size < 0 || size > SshUploadRules.MaxBytes ? SshUploadRules.TooLarge : null;
            if (fail is not null) { LogRefused(size, fail); await ReplyAsync(SshProtocol.FileFailed(id, fail), ct).ConfigureAwait(false); return; }
            _busy = true; _id = id; _size = size; _got = 0;
            var channel = _channel = Channel.CreateBounded<byte[]>(new BoundedChannelOptions(8) { SingleReader = true, SingleWriter = true });
            var cts = _cts = CancellationTokenSource.CreateLinkedTokenSource(ct);
            _ = RunAsync(id, new SshUploadRequest(dir, name, overwrite, size), channel, cts, ct);
        }

        private async Task RunAsync(int id, SshUploadRequest request, Channel<byte[]> channel, CancellationTokenSource cts, CancellationToken ct)
        {
            byte[]? reply;
            try
            {
                var path = await session.UploadAsync(request, new ChannelStream(channel.Reader, cts.Token), cts.Token).ConfigureAwait(false);
                reply = SshProtocol.FileDone(id, path);
                Log(1, request.Size, "ok");
            }
            catch (SshUploadException e) { reply = SshProtocol.FileFailed(id, e.Code); Log(0, _got, e.Code); }
            catch (OperationCanceledException) { reply = null; Log(0, _got, "cancelled"); }
            catch (Exception) { reply = SshProtocol.FileFailed(id, SshUploadRules.Failed); Log(0, _got, SshUploadRules.Failed); }
            if (_id == id) _id = -1;
            channel.Writer.TryComplete();
            cts.Cancel();
            _busy = false;
            if (reply is not null) await ReplyAsync(reply, ct).ConfigureAwait(false);
        }

        public async Task ChunkAsync(ReadOnlyMemory<byte> message, CancellationToken ct)
        {
            var id = BinaryPrimitives.ReadInt32BigEndian(message.Span[1..5]);
            if (id != _id || _channel is null || _cts is null) return;          // a file that already ended or failed: the rest is dropped
            _got += message.Length - 5;
            if (_got > _size) { Cancel(id); await ReplyAsync(SshProtocol.FileFailed(id, SshUploadRules.TooLarge), ct).ConfigureAwait(false); return; }
            try { await _channel.Writer.WriteAsync(message[5..].ToArray(), _cts.Token).ConfigureAwait(false); }
            catch (Exception e) when (e is OperationCanceledException or ChannelClosedException) { /* the write ended */ }
        }

        public async Task EndAsync(int id, CancellationToken ct)
        {
            if (id != _id || _channel is null) return;
            if (_got != _size) { Cancel(id); await ReplyAsync(SshProtocol.FileFailed(id, SshUploadRules.Failed), ct).ConfigureAwait(false); return; }
            _channel.Writer.TryComplete();
        }

        public void Cancel(int id) { if (id == _id) { _id = -1; Abort(); } }

        /// <summary>Ends the running upload: the channel ends with a cancellation so the blocked SFTP read throws, and the token is cancelled. Also called when the relay ends.</summary>
        public void Abort()
        {
            _channel?.Writer.TryComplete(new OperationCanceledException());
            try { _cts?.Cancel(); } catch (ObjectDisposedException) { /* ended already */ }
        }

        private async Task ReplyAsync(byte[] message, CancellationToken ct)
        {
            try { await flow.SendAsync(ws, message, ct).ConfigureAwait(false); }
            catch (Exception e) when (e is WebSocketException or OperationCanceledException or ObjectDisposedException or InvalidOperationException) { /* the browser is gone */ }
        }
    }

    /// <summary>A read-only stream over the chunks of a channel (the SFTP write reads it on its own thread).</summary>
    private sealed class ChannelStream(ChannelReader<byte[]> reader, CancellationToken ct) : Stream
    {
        private byte[] _current = [];
        private int _at;

        public override int Read(byte[] buffer, int offset, int count)
        {
            while (_at >= _current.Length)
            {
                if (!reader.WaitToReadAsync(ct).AsTask().GetAwaiter().GetResult() || !reader.TryRead(out var next)) return 0;
                _current = next; _at = 0;
            }
            var n = Math.Min(count, _current.Length - _at);
            Array.Copy(_current, _at, buffer, offset, n);
            _at += n;
            return n;
        }

        public override bool CanRead => true;
        public override bool CanSeek => false;
        public override bool CanWrite => false;
        public override long Length => throw new NotSupportedException();
        public override long Position { get => throw new NotSupportedException(); set => throw new NotSupportedException(); }
        public override void Flush() { }
        public override long Seek(long offset, SeekOrigin origin) => throw new NotSupportedException();
        public override void SetLength(long value) => throw new NotSupportedException();
        public override void Write(byte[] buffer, int offset, int count) => throw new NotSupportedException();
    }

    /// <summary>Haelt das Lesen der Shell an, solange der Browser "Pause" gemeldet hat.</summary>
    internal sealed class Flow
    {
        private readonly SemaphoreSlim _send = new(1, 1);          // nur ein Senden auf einmal: die Pumpe und die Antworten auf Pings teilen den WebSocket
        private TaskCompletionSource? _gate;

        public async Task SendAsync(WebSocket ws, ReadOnlyMemory<byte> message, CancellationToken ct)
        {
            await _send.WaitAsync(ct).ConfigureAwait(false);
            try { await ws.SendAsync(message, WebSocketMessageType.Binary, true, ct).ConfigureAwait(false); }
            finally { _send.Release(); }
        }

        /// <summary>Waits until no send runs (at most <paramref name="timeout"/>) and keeps every later send from starting: they wait until their token ends.
        /// Called once, when the relay ends, so that cancelling the loops never cuts a send in half.</summary>
        public Task<bool> HoldAsync(TimeSpan timeout) => _send.WaitAsync(timeout);

        /// <summary>Lets sending go on after the first messages of an attachment (they go straight to the socket while the send is held).</summary>
        public void Free() => _send.Release();

        private readonly object _lock = new();

        public void Pause() { lock (_lock) _gate ??= new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously); }

        public void Resume() { TaskCompletionSource? g; lock (_lock) { g = _gate; _gate = null; } g?.TrySetResult(); }

        public Task WaitAsync(CancellationToken ct) { Task? t; lock (_lock) t = _gate?.Task; return t is null ? Task.CompletedTask : t.WaitAsync(ct); }
    }

    private static async Task WatchAsync(Func<CancellationToken, Task<bool>> alive, TimeSpan every, CancellationToken ct)
    {
        using var timer = new PeriodicTimer(every);
        while (await timer.WaitForNextTickAsync(ct).ConfigureAwait(false))
        {
            if (!await alive(ct).ConfigureAwait(false)) return;
        }
    }

    private static async Task FinishAsync(WebSocket ws, byte[] message, CancellationToken ct)
    {
        try
        {
            using var limit = CancellationTokenSource.CreateLinkedTokenSource(ct);
            limit.CancelAfter(TimeSpan.FromSeconds(3));
            await ws.SendAsync(message, WebSocketMessageType.Binary, true, limit.Token).ConfigureAwait(false);
        }
        catch (Exception e) when (e is WebSocketException or OperationCanceledException or ObjectDisposedException or InvalidOperationException)
        {
            // der Browser ist schon weg
        }
    }

    /// <summary>
    /// Schliesst den WebSocket ordentlich: Close-Rahmen senden und die Antwort des Browsers abwarten (dabei wird weggelesen, was noch unterwegs ist, zum Beispiel ein Ping).
    /// Ohne das schliesst der Server den Socket mit ungelesenen Daten darin; Linux schickt dann ein RST statt FIN, und der Browser wirft die schon angekommene letzte
    /// Ausgabe, das Ende und den Close-Rahmen weg und meldet nur "1006" (so ging beim Beenden der Shell die letzte Ausgabe verloren).
    /// </summary>
    private static async Task CloseAsync(WebSocket ws, Task receiving)
    {
        // the receive loop is still reading: the close frame goes out and the browser's answer ends the loop
        if (ws.State is not (WebSocketState.Open or WebSocketState.CloseReceived)) return;
        try
        {
            using var limit = new CancellationTokenSource(TimeSpan.FromSeconds(3));
            await ws.CloseOutputAsync(WebSocketCloseStatus.NormalClosure, null, limit.Token).ConfigureAwait(false);
            await Task.WhenAny(receiving, Task.Delay(Timeout.Infinite, limit.Token)).ConfigureAwait(false);
        }
        catch (Exception e) when (e is OperationCanceledException or WebSocketException or ObjectDisposedException or InvalidOperationException)
        {
            // egal
        }
    }

    private static async Task CloseAsync(WebSocket ws)
    {
        if (ws.State is not (WebSocketState.Open or WebSocketState.CloseReceived)) return;
        try
        {
            using var limit = new CancellationTokenSource(TimeSpan.FromSeconds(3));
            await ws.CloseOutputAsync(WebSocketCloseStatus.NormalClosure, null, limit.Token).ConfigureAwait(false);
            if (ws.State != WebSocketState.CloseSent) return;
            var scratch = new byte[256];
            while (ws.State == WebSocketState.CloseSent)
            {
                var r = await ws.ReceiveAsync(scratch, limit.Token).ConfigureAwait(false);
                if (r.MessageType == WebSocketMessageType.Close) break;
            }
        }
        catch (Exception e) when (e is OperationCanceledException or WebSocketException or ObjectDisposedException or InvalidOperationException)
        {
            // egal
        }
    }
}

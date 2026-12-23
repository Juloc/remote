using System.Text.Json;
using Base.Web.Net;
using Base.Web.Settings;
using Remote.Integrations;
using Remote.Integrations.Display;
using Remote.Integrations.Display.Rdp.Drive;
using Remote.Integrations.Ssh;

namespace Remote.Sessions;

/// <summary>What the settings say now (<see cref="SessionSettingRules"/>), with the defaults for what is not set.</summary>
public sealed record SessionLimits(int KeepSeconds, int MaxSessions, bool RdpGfx, DriveRoot Drive, OutboundRules Network)
{
    /// <summary>What an administrator allowed in the server's own networks; <see cref="SessionSettings.ForAsync"/> makes the rules of one target of it.</summary>
    public OwnTargets Own { get; init; } = OwnTargets.None;

    /// <summary>The most bytes one copy from server to server may move.</summary>
    public long CopyMaxBytes { get; init; } = SessionSettingRules.DefaultCopyMaxMb * 1024L * 1024;
}

/// <summary>
/// Reads the settings of the sessions and hands them to the engine, which holds them as plain values (the relay's keep time, the registry's limit, the RDPGFX switch). Read again when the last read is older than
/// <see cref="Fresh"/>, at the moment a session is opened, so a change on the settings page holds from the next session without a restart (OPS-03). The time comes from the TimeProvider (CODE-05).
/// </summary>
public sealed class SessionSettings(SettingsStore store, ScreenRelay relay, SshRelay terminals, SessionRegistry registry, IOutboundPolicy outbound, TimeProvider time, ILogger<SessionSettings> log, IConfiguration config)
{
    public static readonly TimeSpan Fresh = TimeSpan.FromSeconds(5);

    private readonly SemaphoreSlim _gate = new(1, 1);
    private SessionLimits? _current;
    private DateTimeOffset _readAt;
    private string? _driveText;

    public async ValueTask<SessionLimits> CurrentAsync(CancellationToken ct)
    {
        if (_current is { } known && time.GetUtcNow() - _readAt < Fresh) return known;
        await _gate.WaitAsync(ct);
        try
        {
            if (_current is { } again && time.GetUtcNow() - _readAt < Fresh) return again;
            var stored = await store.GetInstanceAsync(ct);
            var keep = Int(stored, SessionSettingRules.KeepSeconds, SessionSettingRules.DefaultKeepSeconds);
            var max = Int(stored, SessionSettingRules.MaxSessions, SessionSettingRules.DefaultMaxSessions);
            var gfx = stored.TryGetValue(SessionSettingRules.RdpGfx, out var g) && g == "true";
            var driveText = Text(stored, SessionSettingRules.DriveRoot);
            var drive = _current is not null && driveText == _driveText ? _current.Drive : DriveRoot.FromSetting(driveText, log);
            _driveText = driveText;
            terminals.UploadEnabled = stored.TryGetValue(SessionSettingRules.TerminalUpload, out var up) && up == "true";
            relay.SetKeep(keep > 0 ? TimeSpan.FromSeconds(keep) : null);
            registry.SetMaxPerUser(max);
            GfxSettings.Enabled = gfx;
            _readAt = time.GetUtcNow();
            var copyMax = Int(stored, SessionSettingRules.CopyMaxMb, SessionSettingRules.DefaultCopyMaxMb) * 1024L * 1024;
            var own = OwnExceptions(stored);
            return _current = new SessionLimits(keep, max, gfx, drive, outbound.Rules(own.Networks)) { CopyMaxBytes = copyMax, Own = own };
        }
        finally { _gate.Release(); }
    }

    /// <summary>The settings for a session to this target: its rules hold what its name leads to now (<see cref="OwnTargets"/>).</summary>
    /// <param name="listed">The machine comes from the JulOS list (the connection names a host of it).</param>
    public async ValueTask<SessionLimits> ForAsync(string host, bool listed, CancellationToken ct)
    {
        var limits = await CurrentAsync(ct);
        if (!listed && limits.Own.Names.Count == 0 && limits.Own.Networks.Count == 0) return limits;
        return limits with { Network = await limits.Own.RulesForAsync(host, outbound, System.Net.Dns.GetHostAddressesAsync, await ClosedAsync(ct), ct, listed) };
    }

    /// <summary>Whether this target is the server itself or the app's database, which nobody can allow.</summary>
    public async ValueTask<bool> IsClosedAsync(string host, CancellationToken ct)
    {
        var closed = await ClosedAsync(ct);
        return (await OwnTargets.AddressesAsync(host, System.Net.Dns.GetHostAddressesAsync, ct)).Any(a => System.Net.IPAddress.IsLoopback(a) || closed.Contains(a));
    }

    /// <summary>Forgets what was read, so a change just made holds for the next session at once.</summary>
    public void Forget() => _readAt = default;

    /// <summary>The server seen from inside (its gateways) and the app's own database: never a target, whatever a name leads to.</summary>
    private async Task<IReadOnlySet<System.Net.IPAddress>> ClosedAsync(CancellationToken ct)
    {
        var closed = OwnTargets.Gateways().ToHashSet();
        try
        {
            var database = new Npgsql.NpgsqlConnectionStringBuilder(config["BASE_DB"] ?? "").Host;
            if (!string.IsNullOrEmpty(database) && !database.StartsWith('/')) foreach (var a in await System.Net.Dns.GetHostAddressesAsync(database, ct)) closed.Add(a);
        }
        catch (Exception e) when (e is ArgumentException or System.Net.Sockets.SocketException) { log.LogDebug(e, "The database's address was not found"); }
        return closed;
    }

    /// <summary>What an administrator allowed although it is own (the list setting, checked again; a list that is not valid allows nothing).</summary>
    private OwnTargets OwnExceptions(IReadOnlyDictionary<string, string> stored)
    {
        if (!stored.TryGetValue(SessionSettingRules.OwnNetworks, out var json)) return OwnTargets.None;
        try
        {
            var lines = JsonSerializer.Deserialize<string[]>(json) ?? [];
            var parsed = OwnTargets.Parse(lines);
            if (parsed.Ok) return parsed.Value;
        }
        catch (JsonException) { /* falls through: nothing is allowed */ }
        log.LogWarning("The setting {Key} is not a list of networks and names: no exception is made", SessionSettingRules.OwnNetworks);
        return OwnTargets.None;
    }

    private static int Int(IReadOnlyDictionary<string, string> stored, string key, int fallback) =>
        stored.TryGetValue(key, out var json) && int.TryParse(json, out var n) ? n : fallback;

    private static string? Text(IReadOnlyDictionary<string, string> stored, string key)
    {
        if (!stored.TryGetValue(key, out var json)) return null;
        try { return JsonSerializer.Deserialize<string>(json); }
        catch (JsonException) { return null; }
    }
}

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
    /// <summary>The most bytes one copy from server to server may move.</summary>
    public long CopyMaxBytes { get; init; } = SessionSettingRules.DefaultCopyMaxMb * 1024L * 1024;
}

/// <summary>
/// Reads the settings of the sessions and hands them to the engine, which holds them as plain values (the relay's keep time, the registry's limit, the RDPGFX switch). Read again when the last read is older than
/// <see cref="Fresh"/>, at the moment a session is opened, so a change on the settings page holds from the next session without a restart (OPS-03). The time comes from the TimeProvider (CODE-05).
/// </summary>
public sealed class SessionSettings(SettingsStore store, ScreenRelay relay, SshRelay terminals, SessionRegistry registry, IOutboundPolicy outbound, TimeProvider time, ILogger<SessionSettings> log)
{
    public static readonly TimeSpan Fresh = TimeSpan.FromSeconds(5);

    private readonly SemaphoreSlim _gate = new(1, 1);
    private SessionLimits? _current;
    private DateTimeOffset _readAt;
    private string? _driveText;

    /// <summary>True when a read that is still fresh says writing to a server is off: a service may say so before it asks anybody to confirm. False says nothing; the check that counts reads <see cref="CurrentAsync"/>.</summary>
    public bool UploadKnownOff => _current is not null && time.GetUtcNow() - _readAt < Fresh && !terminals.UploadEnabled;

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
            return _current = new SessionLimits(keep, max, gfx, drive, outbound.Rules(OwnExceptions(stored))) { CopyMaxBytes = copyMax };
        }
        finally { _gate.Release(); }
    }

    /// <summary>The networks an administrator allowed although they are own (the list setting, checked again by the base's parser; a list that is not valid allows nothing).</summary>
    private IReadOnlyList<System.Net.IPNetwork> OwnExceptions(IReadOnlyDictionary<string, string> stored)
    {
        if (!stored.TryGetValue(SessionSettingRules.OwnNetworks, out var json)) return [];
        try
        {
            var lines = JsonSerializer.Deserialize<string[]>(json) ?? [];
            var parsed = Outbound.ParseNetworks(string.Join('\n', lines));
            if (parsed.Ok) return parsed.Value;
        }
        catch (JsonException) { /* falls through: nothing is allowed */ }
        log.LogWarning("The setting {Key} is not a list of networks: no exception is made", SessionSettingRules.OwnNetworks);
        return [];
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

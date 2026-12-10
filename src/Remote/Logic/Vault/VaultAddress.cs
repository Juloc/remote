using Base.Web.Settings;

namespace Remote.Vault;

/// <summary>
/// The address of the vault as the content policy needs it, kept in memory: <c>BaseAppOptions.ConnectSources</c> is asked for every request and must not do I/O (SEC-02). It is read once at the start
/// (<see cref="LoadAsync"/>) and replaced when the settings page saves (<see cref="Apply"/>), so a change holds at once. The state is one reference, replaced as a whole.
/// </summary>
public sealed class VaultAddress(SettingsStore store)
{
    private volatile IReadOnlyList<string> _sources = [];

    /// <summary>The origins to add after <c>connect-src 'self'</c>: the vault's, or none.</summary>
    public IReadOnlyList<string> Sources => _sources;

    public async Task LoadAsync(CancellationToken ct = default) => Apply(await store.GetInstanceAsync(ct));

    /// <summary>Takes the vault's origin from the installation's settings by key (as the read service gives them).</summary>
    public void Apply(IReadOnlyDictionary<string, string> stored) =>
        _sources = stored.TryGetValue(VaultSettingRules.Address, out var json) && VaultSettingRules.OriginOf(json) is { } origin ? [origin] : [];
}

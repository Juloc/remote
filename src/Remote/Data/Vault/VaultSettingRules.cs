using System.Text.Json;
using Base.Service;
using Base.Web.Settings;

namespace Remote.Vault;

/// <summary>
/// The one setting of the vault on the server side (OPS-03): where the person's own Vaultwarden is. The browser talks to it directly (encrypted data only), so the content policy of every page names this one origin after
/// <c>connect-src 'self'</c> (SEC-02, decision 450); <see cref="VaultAddress"/> holds it in memory for that. Empty means the vault is off. Lock time, PIN and biometric are per device in the browser, not settings here.
/// </summary>
public static class VaultSettingRules
{
    /// <summary>The origin of the Vaultwarden (<c>https://host[:port]</c>), or empty: no vault. Stored in the form <see cref="SecurityHeaders.ConnectOrigin"/> writes.</summary>
    public const string Address = "remote.vault.address";

    /// <summary>The code a wrong address stands under at its field (<c>form.error.vault_address</c>).</summary>
    public const string WrongAddress = "vault_address";

    public static IReadOnlyList<SettingRule> All { get; } = [new(Address, SettingScope.Instance, Normalize)];

    public static IReadOnlyList<SettingField> Fields { get; } = [SettingField.Text(Address, "rs.set.vault_address", 255, "", "rs.set.vault_address_hint")];

    /// <summary>The stored JSON of a value, or null when it is no https origin: empty stays empty (the vault is off), anything else must pass <see cref="SecurityHeaders.ConnectOrigin"/>, which also drops the default port and a trailing "/".</summary>
    public static string? Normalize(JsonElement value)
    {
        if (value.ValueKind != JsonValueKind.String || value.GetString()?.Trim() is not { } text) return null;
        if (text.Length == 0) return "\"\"";
        return SecurityHeaders.ConnectOrigin(text) is { } origin ? JsonSerializer.Serialize(origin) : null;
    }

    /// <summary>The origin in a stored value (the JSON text of the setting), or null when none is set or the value is no origin.</summary>
    public static string? OriginOf(string? json)
    {
        if (string.IsNullOrEmpty(json)) return null;
        try { return SecurityHeaders.ConnectOrigin(JsonSerializer.Deserialize<string>(json)); }
        catch (JsonException) { return null; }
    }
}

using Base.Accounts;
using Base.Core;
using Base.Service;
using Base.Ui;
using Base.Web;
using Base.Web.Net;
using Base.Web.Settings;
using Remote.Sessions;
using Remote.Vault;

namespace Remote.Settings;

/// <summary>
/// The settings of Remote for the installation (OPS-03): how long a desktop session lives on without a browser, how many sessions one person may have open, the RDPGFX switch, the one folder a connection may share, and the address of the vault (a Vaultwarden the browser asks directly, SEC-02). Whoever holds
/// <see cref="BasePermissions.Settings"/> (the role admin always) changes them; a change holds from the next session (<see cref="SessionSettings"/>). Every wrong field is named at once (FORM-02).
/// </summary>
[Page("/settings/remote", BasePermissions.Settings, MaxBody = 8192)]
public sealed class RemoteSettingsPage(ReadInstallationSettings read, SaveInstallationSettings save, SettingRules rules, VaultAddress vault) : Page
{
    private static readonly SettingsSection[] Sections = [new("rs.set.sessions", SessionSettingRules.Fields), new("rs.set.network", SessionSettingRules.NetworkFields), new("rs.set.vault", VaultSettingRules.Fields)];
    private static readonly IReadOnlyList<SettingField> AllFields = [.. Sections.SelectMany(section => section.Fields)];

    private IReadOnlyDictionary<string, string> _stored = new Dictionary<string, string>();
    private string _wrongNetworks = "";        // the entries of the network list that are no network, named beside the field (FORM-02)

    public override async ValueTask Load(PageContext c)
    {
        var settings = await c.Run(read, default);
        if (!settings.Ok) { c.Fail(settings.Error!); return; }
        _stored = settings.Value;
    }

    public override async ValueTask<PageResult> Post(PageContext c, FormData form)
    {
        var (input, error) = SettingsGroup.Read(form, AllFields, rules, SettingScope.Instance);
        if (error is not null) return PageResult.From(NamedAddressError(NamedNetworkError(error, form)));
        var result = await c.Run(save, input!);
        if (!result.Ok) return PageResult.From(result.Error!);
        // the content policy holds the vault's origin in memory: tell it what was stored (the rule's normal form), so the change holds from the next page
        var stored = await c.Run(read, default);
        if (stored.Ok) vault.Apply(stored.Value);
        return PageResult.Redirect("/settings/remote", "settings.saved");
    }

    /// <summary>A refused address stands at its field with its own words (<c>form.error.vault_address</c>) instead of the general "not valid" (I18N-02).</summary>
    private static Error NamedAddressError(Error error) =>
        error.Fields is { } fields && fields.TryGetValue(VaultSettingRules.Address, out var code) && code == Validator.NotValid
            ? error with { Fields = new Dictionary<string, string>(fields) { [VaultSettingRules.Address] = VaultSettingRules.WrongAddress } }
            : error;

    /// <summary>A wrong network list stands at its field with its own words, and every entry that is no network is named (<see cref="Define"/> shows them); the base's parser says which.</summary>
    private Error NamedNetworkError(Error error, FormData form)
    {
        if (error.Fields is not { } fields || !fields.ContainsKey(SessionSettingRules.OwnNetworks)) return error;
        var parsed = Outbound.ParseNetworks(string.Join('\n', form.Get(SessionSettingRules.OwnNetworks).Split('\n').Select(line => line.Trim())));
        if (parsed.Ok) return error;
        _wrongNetworks = string.Join(", ", parsed.Error!.Fields?.Keys ?? []);
        return error with { Fields = new Dictionary<string, string>(fields) { [SessionSettingRules.OwnNetworks] = SessionSettingRules.WrongOwnNetworks } };
    }

    public override void Define(PageBody page)
    {
        page.Title("rs.set.title").Sub("rs.set.sub").Back("/settings").Layout("narrow stack");
        if (_wrongNetworks.Length > 0) page.Add(new Notice("danger", new NamedEntries("rs.set.own_wrong", _wrongNetworks)));
        page.Add(new SettingsForm(Sections, _stored, Form, "/settings/remote") { Save = true });
    }
}

/// <summary>A sentence with the entries a person typed (data, written as text and never as markup, SEC-05).</summary>
internal sealed class NamedEntries(string key, string entries) : IComponent
{
    public void Write(ref Html h) => h.T(key, "entries", entries);
}

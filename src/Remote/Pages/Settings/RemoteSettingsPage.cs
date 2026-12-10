using Base.Accounts;
using Base.Core;
using Base.Service;
using Base.Ui;
using Base.Web;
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
    private static readonly SettingsSection[] Sections = [new("rs.set.sessions", SessionSettingRules.Fields), new("rs.set.vault", VaultSettingRules.Fields)];
    private static readonly IReadOnlyList<SettingField> AllFields = [.. Sections.SelectMany(section => section.Fields)];

    private IReadOnlyDictionary<string, string> _stored = new Dictionary<string, string>();

    public override async ValueTask Load(PageContext c)
    {
        var settings = await c.Run(read, default);
        if (!settings.Ok) { c.Fail(settings.Error!); return; }
        _stored = settings.Value;
    }

    public override async ValueTask<PageResult> Post(PageContext c, FormData form)
    {
        var (input, error) = SettingsGroup.Read(form, AllFields, rules, SettingScope.Instance);
        if (error is not null) return PageResult.From(NamedAddressError(error));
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

    public override void Define(PageBody page)
    {
        page.Title("rs.set.title").Sub("rs.set.sub").Back("/settings").Layout("narrow stack");
        page.Add(new SettingsForm(Sections, _stored, Form, "/settings/remote") { Save = true });
    }
}

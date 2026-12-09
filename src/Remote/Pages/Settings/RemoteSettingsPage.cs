using Base.Accounts;
using Base.Core;
using Base.Service;
using Base.Ui;
using Base.Web;
using Base.Web.Settings;
using Remote.Sessions;

namespace Remote.Settings;

/// <summary>
/// The settings of the sessions for the installation (OPS-03): how long a desktop session lives on without a browser, how many sessions one person may have open, the RDPGFX switch and the one folder a connection may share. Whoever holds
/// <see cref="BasePermissions.Settings"/> (the role admin always) changes them; a change holds from the next session (<see cref="SessionSettings"/>). Every wrong field is named at once (FORM-02).
/// </summary>
[Page("/settings/remote", BasePermissions.Settings, MaxBody = 8192)]
public sealed class RemoteSettingsPage(ReadInstallationSettings read, SaveInstallationSettings save, SettingRules rules) : Page
{
    private IReadOnlyDictionary<string, string> _stored = new Dictionary<string, string>();

    public override async ValueTask Load(PageContext c)
    {
        var settings = await c.Run(read, default);
        if (!settings.Ok) { c.Fail(settings.Error!); return; }
        _stored = settings.Value;
    }

    public override async ValueTask<PageResult> Post(PageContext c, FormData form)
    {
        var (input, error) = SettingsGroup.Read(form, SessionSettingRules.Fields, rules, SettingScope.Instance);
        if (error is not null) return PageResult.From(error);
        var result = await c.Run(save, input!);
        return result.Ok ? PageResult.Redirect("/settings/remote", "settings.saved") : PageResult.From(result.Error!);
    }

    public override void Define(PageBody page)
    {
        page.Title("rs.set.title").Sub("rs.set.sub").Back("/settings").Layout("narrow stack");
        page.Add(new SettingsGroup("rs.set.sessions", SessionSettingRules.Fields, _stored, Form, "/settings/remote"));
    }
}

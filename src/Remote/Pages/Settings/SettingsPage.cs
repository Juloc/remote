using Base.Accounts;
using Base.Service;
using Base.Ui;
using Base.Web;
using Base.Web.Pages;

namespace Remote.Settings;

/// <summary>The settings of the app: the base's appearance card (light or dark, colour, language), and for the administrator a way to the settings of the sessions. The account, the devices and the connection to JulOS (<c>/settings/connect</c>) are pages of the base. Any signed-in person changes their own settings.</summary>
[Page("/settings", Permissions.Session, MaxBody = 4096)]
public sealed class SettingsPage : Page
{
    private Caller _caller = null!;
    private bool _admin;

    public override ValueTask Load(PageContext c)
    {
        _caller = c.Caller!;
        _admin = c.Allows(BasePermissions.Settings);
        return ValueTask.CompletedTask;
    }

    public override void Define(PageBody page)
    {
        page.Title("settings.title").Layout("columns");
        page.Add(AppearanceCard.For(_caller, Form, "/settings"));
        if (_admin) page.Add(new Card("rs.set.sessions", new Muted("rs.set.sub"), new El(Tag.Div, new LinkButton("/settings/remote", "rs.set.open", ButtonKind.Tonal) { IconName = Ic.Sliders }).Class("form-actions")));
    }
}

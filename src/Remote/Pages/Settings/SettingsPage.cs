using Base.Accounts;
using Base.Service;
using Base.Ui;
using Base.Web;
using Base.Web.Pages;
using Remote.Vault;

namespace Remote.Settings;

/// <summary>The settings of the app: the base's appearance card (light or dark, colour, language), and for the administrator a way to the settings of the sessions. The account, the devices and the connection to JulOS (<c>/settings/connect</c>) are pages of the base. Any signed-in person changes their own settings.</summary>
[Page("/settings", Permissions.Session, MaxBody = 4096)]
public sealed class SettingsPage(VaultAddress vault) : Page
{
    private Caller _caller = null!;

    public override ValueTask Load(PageContext c)
    {
        _caller = c.Caller!;
        return ValueTask.CompletedTask;
    }

    public override void Define(PageBody page)
    {
        page.Title("settings.title").Layout("columns");
        page.Add(new SettingsAreas());                 // a phone lists the areas here (UI-12); a computer has them in the menu
        page.Add(AppearanceCard.For(_caller, Form, "/settings"));
        page.Add(new Card("rs.pictures", new Muted("rs.pictures_sub"), new El(Tag.Div, new LinkButton("/settings/pictures", "rs.pictures_change", ButtonKind.Quiet) { IconName = Ic.Edit }).Class("form-actions")));
        // the settings of the vault on this device live in the browser (decision 9): a card for the script to fill, and the sentence that says so for a page without script (PAGE-01)
        if (vault.Sources.FirstOrDefault() is { } origin)
        {
            page.Add(new Card("rs.vault.dev_title", new Muted("rs.vault.dev_sub"),
                new El(Tag.Div, new Notice("", new T("vt.dev.script"))).Class("vt-needs-script"),
                new El(Tag.Div).Class("vt-device").Flag(Attr.Hidden).Set(Attr.Data("vault"), origin).Set(Attr.Data("vault-person"), _caller.UserId.ToString())) { Wide = true });
            page.Add(new VaultTexts());
        }
    }
}

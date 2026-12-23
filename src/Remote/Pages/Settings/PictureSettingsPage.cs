using Base.Core;
using Base.Service;
using Base.Ui;
using Remote.Connections;

namespace Remote.Settings;

/// <summary>Whether Remote keeps a small picture of each computer for the start page (docs/DECISIONS.md 46). On unless switched off; off deletes what was kept. Terminals are never pictured.</summary>
[Page("/settings/pictures", RemotePermissions.Use, MaxBody = 4096)]
public sealed class PictureSettingsPage(ReadPictureChoice read, SavePictureChoice save) : Page
{
    private bool _keep = true;

    public override async ValueTask Load(PageContext c)
    {
        var result = await c.Run(read, default);
        if (result.Ok) _keep = result.Value.Keep;
    }

    public override async ValueTask<PageResult> Post(PageContext c, FormData form)
    {
        var result = await c.Run(save, new PictureChoice(form.Get("keep") == "1"));
        return result.Ok ? PageResult.Redirect("/settings/pictures", "settings.saved") : PageResult.From(result.Error!);
    }

    public override void Define(PageBody page)
    {
        page.Title("rs.pictures").Back("/settings").Layout("narrow stack");
        page.Add(new Form("/settings/pictures",
            new Card("rs.pictures", new Muted("rs.pictures_sub"), new FormCheck("keep", "rs.pictures_keep", Form, _keep)),
            new El(Tag.Div, new Button("common.save", ButtonKind.Primary) { IconName = Ic.Check }).Class("form-actions")));
    }
}

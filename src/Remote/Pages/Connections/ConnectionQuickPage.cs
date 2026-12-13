using System.Globalization;
using Base.Core;
using Base.Ui;

namespace Remote.Connections;

/// <summary>
/// Quick connect: a target and a login typed now, and "Connect" opens the session without saving anything (<see cref="QuickConnect"/>): the login stays in the server's memory for this one connection, the vault and the list are not touched. The
/// session page then works as for a saved connection, without a link to change it. Without script it is the same form and a redirect. A wrong input shows every wrong field (FORM-02).
/// </summary>
[Page("/connections/quick", RemotePermissions.Use, MaxBody = 8 * 1024)]
[Budget(Calls = 1, Trips = 1, Ms = 400)]
public sealed class ConnectionQuickPage(QuickConnect connect) : Page
{
    private string _kind = ConnectionKinds.Rdp;

    public override ValueTask Load(PageContext c)
    {
        _kind = ConnectionForm.KindOf(c.Query("kind"), FormData.Empty);
        return ValueTask.CompletedTask;
    }

    public override async ValueTask<PageResult> Post(PageContext c, FormData form)
    {
        _kind = ConnectionForm.KindOf(c.Query("kind"), form);
        var port = int.TryParse(form.Get("port"), NumberStyles.None, CultureInfo.InvariantCulture, out var p) ? p : (int?)null;
        if (form.Get("port").Length > 0 && port is null) port = 0;            // not a number: told as wrong, not replaced by the default
        var result = await c.Run(connect, new QuickInput(form.Get("kind"), form.Get("address"), port, form.Get("user"), form.Get("password")));
        return result.Ok ? PageResult.Redirect("/session/" + result.Value.Id.ToString("D")) : PageResult.From(result.Error!);
    }

    public override void Define(PageBody page)
    {
        page.Title("rs.quick").Sub("rs.quick_sub").Back("/connections").Layout("narrow stack");
        page.Add(new Form("/connections/quick",
            new Card("rs.g.connection",
                new FormSegmented("kind", "rs.f.kind", Form, [new(ConnectionKinds.Rdp, "rs.kind_pick.rdp"), new(ConnectionKinds.Vnc, "rs.kind_pick.vnc"), new(ConnectionKinds.Ssh, "rs.kind_pick.ssh")], _kind),
                new FormControl("address", "rs.f.address", Form, maxLength: 253).Required().Raw().Hints("off"),
                new FormControl("port", "rs.f.port", Form, ControlKind.Number).Range("1", "65535").Hint("rs.f.port_hint")),
            new Card("rs.g.login",
                new FormControl("user", "rs.f.user", Form, maxLength: ConnectionRules.MaxUser).Hints("off"),
                new FormControl("password", "rs.f.password", Form, ControlKind.Password, maxLength: ConnectionRules.MaxPassword).NoEcho().Hints("new-password").Hint("rs.quick_password_hint")),
            new El(Tag.Div, new LinkButton("/connections", "common.cancel", ButtonKind.Quiet) { IconName = Ic.X }, new Button("rs.quick_go", ButtonKind.Primary) { IconName = "play" }).Class("form-actions")));
    }
}

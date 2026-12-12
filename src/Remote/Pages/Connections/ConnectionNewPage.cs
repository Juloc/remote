using Base.Core;
using Base.Ui;
using Remote.Integrations.JulOs;

namespace Remote.Connections;

/// <summary>
/// "New connection": first the kind (three links, so the form after it holds exactly the fields of that kind), then the form. <c>?host=</c> names the machine the connection is for (from the list of machines). A wrong input shows the form again with every
/// wrong field named (FORM-02); a good one saves in the vault of JulOS and leads to the list. Without JulOS the page says so, as the list does.
/// </summary>
[Page("/connections/new", RemotePermissions.Use, MaxBody = 32 * 1024)]
[Budget(Calls = 3, Trips = 3, Ms = 400)]       // PERF-02: the list of machines comes from JulOS over the network
public sealed class ConnectionNewPage(ListConnections read, SaveConnection save) : Page
{
    private string _kind = "";
    private Guid? _host;
    private IReadOnlyList<HostRow> _machines = [];
    private Error? _problem;

    public override async ValueTask Load(PageContext c)
    {
        _kind = ConnectionForm.Kind(c.Query("kind"));
        _host = c.QueryGuid("host");
        var result = await c.Run(read, default);
        if (!result.Ok) { _problem = result.Error; return; }
        // a machine that has a connection already may get another: the list of machines of the answer holds only those without one, so the choice is made of both
        _machines = [.. result.Value.Machines, .. result.Value.Connections.Where(r => r.Connection.HostId is not null && r.MachineName is not null).DistinctBy(r => r.Connection.HostId).Select(r => new HostRow(r.Connection.HostId!.Value, r.MachineName!, null, null, null))];
    }

    public override async ValueTask<PageResult> Post(PageContext c, FormData form)
    {
        await Load(c);
        var input = ConnectionForm.Read(form, null, 0);
        var result = await c.Run(save, input);
        return result.Ok ? PageResult.Redirect("/connections", "rs.hint.saved") : PageResult.From(result.Error!);
    }

    public override void Define(PageBody page)
    {
        page.Title("rs.new").Back("/connections").Layout("narrow stack");
        if (_problem is { } problem) { page.Add(new Notice("warn", new T("err." + problem.Code))); page.Add(new El(Tag.Div, new LinkButton("/settings/connect", "rs.connect_julos", ButtonKind.Primary) { IconName = Ic.Key }).Class("form-actions")); return; }
        if (_kind.Length == 0)
        {
            var suffix = _host is { } h ? "&host=" + h : "";
            page.Add(new Card("rs.choose_kind", new El(Tag.Div,
                new LinkButton("/connections/new?kind=rdp" + suffix, "rs.kind_pick.rdp", ButtonKind.Tonal) { IconName = Ic.Monitor },
                new LinkButton("/connections/new?kind=vnc" + suffix, "rs.kind_pick.vnc", ButtonKind.Tonal) { IconName = Ic.Eye },
                new LinkButton("/connections/new?kind=ssh" + suffix, "rs.kind_pick.ssh", ButtonKind.Tonal) { IconName = Ic.Cpu }).Class("form-actions")));
            return;
        }
        page.Add(ConnectionForm.Build(Action(), _kind, null, 0, _machines, _host, Form));
    }

    private string Action() => "/connections/new" + (_host is { } h ? "?host=" + h : "") ;
}

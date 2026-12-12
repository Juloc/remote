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
        _kind = ConnectionForm.KindOf(c.Query("kind"), form);        // the form posts back with its kind, so a wrong input shows the same form again, not the choice (FORM-02)
        _host ??= ConnectionForm.HostOf(form);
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
            page.Add(new Card("rs.choose_kind", new RowList(
                new ListRow(new Lead(Ic.Monitor), new T("rs.kind_pick.rdp"), null) { Href = "/connections/new?kind=rdp" + suffix },
                new ListRow(new Lead(Ic.Eye), new T("rs.kind_pick.vnc"), null) { Href = "/connections/new?kind=vnc" + suffix },
                new ListRow(new Lead(Ic.Cpu), new T("rs.kind_pick.ssh"), null) { Href = "/connections/new?kind=ssh" + suffix })));
            return;
        }
        page.Add(ConnectionForm.Build(Action(), _kind, null, 0, _machines, _host, Form));
    }

    private string Action() => ActionOf(_kind, _host);

    /// <summary>Where the form posts: with the kind (and the machine), so the answer to a wrong input is the same form.</summary>
    internal static string ActionOf(string kind, Guid? host) => "/connections/new?kind=" + kind + (host is { } h ? "&host=" + h : "");
}

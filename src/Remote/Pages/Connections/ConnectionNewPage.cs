using Base.Core;
using Base.Ui;
using Remote.Integrations.JulOs;

namespace Remote.Connections;

/// <summary>
/// "New connection": one form (decision 18). Its first field is the kind (Desktop RDP, Desktop VNC, Terminal SSH; RDP unless <c>?kind=</c> names another), the fields below change in place with a script and all show without. <c>?host=</c> names the machine the connection is for (from the list of machines). A wrong input shows the form again with every
/// wrong field named (FORM-02); a good one is saved (in the app's own store, or in the vault of JulOS when it is connected) and leads to the list. Without JulOS there is no machine to choose, only an address.
/// </summary>
[Page("/connections/new", RemotePermissions.Use, MaxBody = 32 * 1024)]
[Budget(Calls = 3, Trips = 4, Ms = 400)]       // PERF-02: the machines come from JulOS over the network, and with JulOS the person's key and own connections are four reads
public sealed class ConnectionNewPage(ListConnections read, SaveConnection save) : Page
{
    private string _kind = ConnectionKinds.Rdp;
    private Guid? _host;
    private IReadOnlyList<HostRow> _machines = [];
    private IReadOnlyList<string> _folders = [];
    private Connection? _prefill;
    private Error? _problem;
    private bool _start;             // opened by "+" of the start page: the short dialog (name, address, kind; the rest behind "More")

    public override async ValueTask Load(PageContext c)
    {
        _kind = ConnectionForm.KindOf(c.Query("kind"), FormData.Empty);
        _host = c.QueryGuid("host");
        _start = c.Query("start") == "1";
        var result = await c.Run(read, default);
        if (!result.Ok) { _problem = result.Error; return; }
        // a machine that has a connection already may get another: the list of machines of the answer holds only those without one, so the choice is made of both
        _folders = ConnectionForm.FoldersOf(result.Value.Connections);
        // "New Claude connection" / "New Codex connection" of a terminal: the source is read from the person's own list, so another person's id gives nothing
        if (c.QueryGuid("from") is { } from && result.Value.Connections.FirstOrDefault(r => r.Connection.Id == from) is { } source && ConnectionForm.Prefill(source.Connection, c.Query("as")) is { } prefill)
        {
            _prefill = prefill;
            _kind = ConnectionKinds.Ssh;
            _host ??= prefill.HostId;
        }
        _machines = [.. result.Value.Machines, .. result.Value.Connections.Where(r => r.Connection.HostId is not null && r.MachineName is not null).DistinctBy(r => r.Connection.HostId).Select(r => new HostRow(r.Connection.HostId!.Value, r.MachineName!, null, null, null))];
    }

    public override async ValueTask<PageResult> Post(PageContext c, FormData form)
    {
        await Load(c);
        _kind = ConnectionForm.KindOf(c.Query("kind"), form);        // the form posts its kind, so a wrong input shows the same form again with the same kind (FORM-02)
        _host ??= ConnectionForm.HostOf(form);
        var input = ConnectionForm.Read(form, null, 0);
        var result = await c.Run(save, input);
        return result.Ok ? PageResult.Redirect("/connections", "rs.hint.saved") : PageResult.From(result.Error!);
    }

    public override void Define(PageBody page)
    {
        page.Title("rs.new").Back("/connections").Layout("narrow stack");
        if (_problem is { } problem) { page.Add(new Notice("warn", new T("err." + problem.Code))); page.Add(new El(Tag.Div, new LinkButton("/settings/connect", "rs.connect_julos", ButtonKind.Primary) { IconName = Ic.Key }).Class("form-actions")); return; }
        if (_start)
        {
            page.AddDialog(new DialogCard("rs.add_machine_title", "/connections",
                [ConnectionForm.Build(Action() + (_host is null ? "?" : "&") + "start=1", _kind, null, 0, _machines, _host, Form, _folders, _prefill, brief: true)],
                [],
                [new LinkButton("/connections/quick", "rs.quick_only", ButtonKind.Neutral) { IconName = "play" }, new Button("rs.add_it", ButtonKind.Primary) { IconName = Ic.Plus, FormId = "conn-new" }],
                'm'));
            return;
        }
        page.Add(ConnectionForm.Build(Action(), _kind, null, 0, _machines, _host, Form, _folders, _prefill));
    }

    private string Action() => ActionOf(_host);

    /// <summary>Where the form posts: with the machine, so the answer to a wrong input is the same form (the kind is a field of the form).</summary>
    internal static string ActionOf(Guid? host) => "/connections/new" + (host is { } h ? "?host=" + h : "");
}

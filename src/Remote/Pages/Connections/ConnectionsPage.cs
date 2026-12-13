using Base.Core;
using Base.Service;
using Base.Ui;
using Remote.Integrations.JulOs;

namespace Remote.Connections;

/// <summary>
/// The connections of the person, grouped by the machine of the JulOS list they belong to (agent online or not), the connections with an address of their own, and the machines that have none yet (each with its "New" link). A search in the
/// name, the address and the machine; a dense table on a wide screen, two lines a row on a phone. Without JulOS (not connected, or without the right <c>vault</c>) the page says so with a link to the connection page instead of a list (SEC-03,
/// I18N-02). The list comes from JulOS: <see cref="ListConnections"/> is an Execute service that opens its own connection to the database (to find the key) and calls JulOS, so the page declares the budget and says why (PERF-02).
/// </summary>
[Page("/connections", RemotePermissions.Use)]
[Budget(Calls = 3, Trips = 3, Ms = 400)]       // PERF-02: the one service reaches JulOS over the network (the vault and the list of machines), so the warm time is JulOS's, not ours
public sealed class ConnectionsPage(ListConnections read) : Page
{
    private ConnectionList _list = new([], [], 0, true);
    private Error? _problem;
    private string _query = "";

    private static readonly Column<ConnectionRow>[] Columns =
    [
        new("rs.col.name", static (ref Html h, ConnectionRow r) => h.Text(r.Connection.Name)) { Link = static (ref Html h, ConnectionRow r) => h.SetUrl(Attr.Href, "/connections/", r.Connection.Id) },
        new("rs.col.kind", static (ref Html h, ConnectionRow r) => { h.T("rs.kind." + r.Connection.Kind); if (r.Connection.Kind == ConnectionKinds.Ssh && r.Connection.Program is not ("shell" or "")) { h.Text(" · "); h.T("rs.prog." + r.Connection.Program); } }) { From = ColumnFrom.M },
        new("rs.col.target", static (ref Html h, ConnectionRow r) => h.Text(Target(r))) { From = ColumnFrom.M },
        new("rs.col.user", static (ref Html h, ConnectionRow r) => h.Text(r.Connection.User)) { From = ColumnFrom.L },
    ];

    private static string Target(ConnectionRow r) => r.Connection.Address.Length > 0 ? r.Connection.Address + ":" + r.Connection.Port : r.MachineName ?? "";

    public override async ValueTask Load(PageContext c)
    {
        _query = (c.Query("q") ?? "").Trim();
        if (_query.Length > 100) _query = _query[..100];
        var result = await c.Run(read, default);
        if (!result.Ok) { _problem = result.Error; return; }          // not connected to JulOS is a state of the page, not a failure of it
        _list = result.Value;
    }

    private bool Matches(ConnectionRow r) =>
        _query.Length == 0 || r.Connection.Name.Contains(_query, StringComparison.CurrentCultureIgnoreCase) || r.Connection.Address.Contains(_query, StringComparison.CurrentCultureIgnoreCase)
        || (r.MachineName?.Contains(_query, StringComparison.CurrentCultureIgnoreCase) ?? false);

    private static void Actions(ref Html h, ConnectionRow r)
    {
        RowAction.Link(ref h, "/session/", r.Connection.Id, "", "rs.open", Ic.Monitor, RowKind.Main);
        RowAction.Link(ref h, "/connections/", r.Connection.Id, "", "rs.edit", Ic.Edit);
    }

    /// <summary>The delete is a small dialog over the list (decision 483, P3); without script the link is the page. No bin: the connections are in the JulOS vault, so it stays final (docs/DECISIONS.md 23).</summary>
    private static readonly TableMenu<ConnectionRow> DeleteMenu = new(static r => r.Connection.Id, MenuItem.Link("rs.delete", "/connections/" + TableMenu<ConnectionRow>.IdMark + "/delete", Ic.Trash, danger: true, dialog: true));

    public override void Define(PageBody page)
    {
        page.Title("rs.connections").Sub("rs.connections_sub");
        if (_problem is { } problem)
        {
            // JulOS missing or without the right: the page is a way to connect it, nothing else (the list would be empty and wrong)
            var link = problem.Code is "julos.missing" or "julos.scope" or "julos.denied";
            page.Add(new Notice(link ? "warn" : "danger", new T("err." + problem.Code)));
            if (link) page.Add(new El(Tag.Div, new LinkButton("/settings/connect", "rs.connect_julos", ButtonKind.Primary) { IconName = Ic.Key }).Class("form-actions"));
            return;
        }

        var search = new Form("/connections", new FormControl("q", "common.search", Form, ControlKind.Search, maxLength: 100, start: _query).LabelHidden("rs.search").Hints("off")) { Get = true, Layout = "" };
        page.Add(new El(Tag.Div, search).Class("toolbar"));
        if (!_list.HostsKnown) page.Add(new Notice("", new T("rs.hosts_unknown")));
        if (_list.Unreadable > 0) page.Add(new Notice("warn", new Say("rs.unreadable", ("count", _list.Unreadable.ToString(System.Globalization.CultureInfo.InvariantCulture)))));

        var shown = _list.Connections.Where(Matches).ToList();
        var byMachine = shown.Where(r => r.MachineName is not null).GroupBy(r => (r.Connection.HostId, r.MachineName)).OrderBy(g => g.Key.MachineName, StringComparer.CurrentCultureIgnoreCase).ToList();
        var online = _list.Machines.ToDictionary(m => m.Id, m => m.Agent?.Online);
        foreach (var g in byMachine) if (g.Key.HostId is { } id) online[id] = g.First().AgentOnline;
        var groups = new List<TableGroup<ConnectionRow>>();
        foreach (var g in byMachine)
        {
            var hostId = g.Key.HostId!.Value;
            var agent = g.First().AgentOnline;
            groups.Add(new TableGroup<ConnectionRow>(g.Key.MachineName!, g.ToList()) { Count = g.Count(), Actions = (ref Html h) => MachineHead(ref h, hostId, agent) });
        }
        foreach (var m in _list.Machines.OrderBy(m => m.Name, StringComparer.CurrentCultureIgnoreCase).Where(m => _query.Length == 0 || m.Name.Contains(_query, StringComparison.CurrentCultureIgnoreCase)))
        {
            var agent = m.Agent?.Online;
            groups.Add(new TableGroup<ConnectionRow>(m.Name, []) { Count = 0, Actions = (ref Html h) => MachineHead(ref h, m.Id, agent) });
        }
        var own = shown.Where(r => r.MachineName is null).ToList();

        if (shown.Count == 0 && groups.Count == 0)
        {
            page.Add(_query.Length > 0 ? new EmptyState(Ic.Search, "rs.none.title", "rs.none.text") : new EmptyState(Ic.Monitor, "rs.empty.title", "rs.empty.text", "/connections/new", "rs.new"));
            return;
        }
        if (groups.Count > 0) page.Add(new Table<ConnectionRow>(new TableGroups<ConnectionRow>(groups), Columns, "rs.empty.title") { LabelKey = "rs.connections", Actions = Actions, RowMenu = DeleteMenu });
        if (own.Count > 0) page.Add(new Card("rs.own_address", new Table<ConnectionRow>(own, Columns, "rs.empty.title") { LabelKey = "rs.own_address", Actions = Actions, RowMenu = DeleteMenu }));
        page.Add(new ActionBar(null, null, new LinkButton("/connections/new", "rs.new", ButtonKind.Primary) { IconName = Ic.Plus }) { Pill = true, InHeadWide = true });
    }

    /// <summary>The right of a machine's head: whether its agent is connected, and the link that adds a connection to it.</summary>
    private static void MachineHead(ref Html h, Guid host, bool? agentOnline)
    {
        if (agentOnline is { } on) Badge.Write(ref h, on ? "rs.agent.online" : "rs.agent.offline", on ? "ok" : "no");
        RowAction.Link(ref h, "/connections/new?host=", host, "", "rs.new_here", Ic.Plus, RowKind.Main);     // Main: a phone hides the quiet ones, and this is the only way to a connection for this machine
    }
}

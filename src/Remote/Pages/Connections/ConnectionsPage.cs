using Base.Core;
using Base.Service;
using Base.Ui;
using Remote.Integrations.JulOs;

namespace Remote.Connections;

/// <summary>
/// The connections of the person, grouped by the machine of the JulOS list they belong to (agent online or not), the connections with an address of their own, and the machines that have none yet (each with its "New" link). A search in the
/// name, the address and the machine; a dense table on a wide screen, two lines a row on a phone. A click on a row or a tile opens the session, editing is in its menu. A switch shows the same groups as a list or as tiles (the base's Table with <c>ListVariant.Tiles</c>; <c>?view=</c>, without script a link; kept for this device in a cookie). Every machine has its mark (<see cref="ConnectionMark"/>). From three connections on, the last used ones (at most 4) stand first. Without JulOS the list is the person's own connections (docs/DECISIONS.md 33); when JulOS should add its own and cannot,
/// a notice says why (I18N-02). <see cref="ListConnections"/> is an Execute service that opens its own connection to the database and may call JulOS, so the page declares the budget and says why (PERF-02).
/// </summary>
[Page("/connections", RemotePermissions.Use)]
[Budget(Calls = 3, Trips = 4, Ms = 400)]       // PERF-02: with JulOS the one service finds the person's key (two reads), reads the own connections and calls JulOS over the network, so the warm time is JulOS's; on its own it is two reads
public sealed class ConnectionsPage(ListConnections read, RecentConnections opened, ReadStartFacts facts) : Page
{
    /// <summary>How many "Last used" rows stand first, and from how many connections on the group is there.</summary>
    private const int RecentShown = 4, RecentFrom = 3;

    private List<ConnectionRow> _recent = [];
    private ConnectionList _list = new([], [], 0, true);
    private Error? _problem;
    private string _query = "";
    private string _view = ViewStart;

    private const string ViewStart = "start", ViewList = "list", ViewTiles = "tiles", ViewCookie = "remote-view";
    private StartFacts _facts = new([], new Dictionary<Guid, long>());

    private static readonly Column<ConnectionRow>[] Columns =
    [
        new("rs.col.name", static (ref Html h, ConnectionRow r) => { ConnectionMark.Write(ref h, r.Connection); h.Text(r.Connection.Name); }) { Link = static (ref Html h, ConnectionRow r) => h.SetUrl(Attr.Href, "/session/", r.Connection.Id) },
        new("rs.col.kind", static (ref Html h, ConnectionRow r) => { h.Open(Tag.Span); h.Set(Attr.Data("kind"), r.Connection.Kind); h.T("rs.kind." + r.Connection.Kind); h.Close(Tag.Span); if (r.Connection.Kind == ConnectionKinds.Ssh && r.Connection.Program is not ("shell" or "")) { h.Text(" · "); h.T("rs.prog." + r.Connection.Program); } }) { From = ColumnFrom.M },
        new("rs.col.target", static (ref Html h, ConnectionRow r) => h.Text(Target(r))) { From = ColumnFrom.M },
        new("rs.col.user", static (ref Html h, ConnectionRow r) => h.Text(r.Connection.User)) { From = ColumnFrom.L },
    ];

    /// <summary>The columns of the list by folder: the machine (or the address) is what stands in the second line of a row.</summary>
    private static readonly Column<ConnectionRow>[] FolderColumns = [Columns[0], Columns[1], new("rs.col.machine", static (ref Html h, ConnectionRow r) => h.Text(r.MachineName ?? Target(r))) { From = ColumnFrom.M }, Columns[3]];

    /// <summary>The columns of a tile: the name with the mark, and one line with the kind and the machine or address.</summary>
    private static readonly Column<ConnectionRow>[] TileColumns = [Columns[0], new("rs.col.kind", static (ref Html h, ConnectionRow r) =>
    {
        h.Open(Tag.Span); h.Set(Attr.Data("kind"), r.Connection.Kind); h.T("rs.kind." + r.Connection.Kind); h.Close(Tag.Span);
        var where = r.MachineName ?? r.Connection.Address;
        if (where.Length > 0) { h.Text(" \u00b7 "); h.Text(where); }
    })];

    /// <summary>Quick connect: a session to a typed target without saving it.</summary>
    private static LinkButton Quick => new("/connections/quick", "rs.quick", ButtonKind.Quiet) { IconName = "play" };

    private static string Target(ConnectionRow r) => r.Connection.Address.Length > 0 ? r.Connection.Address + ":" + r.Connection.Port : r.MachineName ?? "";

    public override async ValueTask Load(PageContext c)
    {
        _query = (c.Query("q") ?? "").Trim();
        if (_query.Length > 100) _query = _query[..100];
        _view = ChooseView(c);
        _settings = c.Allows(Base.Accounts.BasePermissions.Settings);
        var result = await c.Run(read, default);
        if (!result.Ok) { _problem = result.Error; return; }          // JulOS does not answer and the person has no connection of their own: a state of the page, not a failure of it
        _list = result.Value;
        if (IsStart)
        {
            var told = await c.Run(facts, default);
            if (told.Ok) _facts = told.Value;
            return;
        }
        if (_query.Length > 0 || _list.Connections.Count < RecentFrom) return;
        var ids = await c.Run(opened, default);
        if (!ids.Ok) return;
        var byId = _list.Connections.ToDictionary(r => r.Connection.Id);
        foreach (var id in ids.Value.Ids)
        {
            if (_recent.Count == RecentShown) break;
            if (byId.TryGetValue(id, out var row)) _recent.Add(row);
        }
    }

    /// <summary>The view of the address, else the one this device chose last; a choice in the address is kept (a cookie, nothing about the person).</summary>
    private static string ChooseView(PageContext c)
    {
        var asked = c.Query("view");
        if (asked is ViewStart or ViewList or ViewTiles)
        {
            c.Request.HttpContext.Response.Cookies.Append(ViewCookie, asked, new CookieOptions { Path = "/", HttpOnly = true, IsEssential = true, SameSite = SameSiteMode.Lax, Secure = c.Request.IsHttps, MaxAge = TimeSpan.FromDays(365) });
            return asked;
        }
        return c.Request.Cookies[ViewCookie] is ViewList or ViewTiles ? c.Request.Cookies[ViewCookie]! : ViewStart;
    }

    /// <summary>How many tiles the start shows; the others are in the list (PERF-04: the page stays small).</summary>
    private const int StartShown = 12;

    /// <summary>Whether the person may open the administration.</summary>
    private bool _settings;

    /// <summary>The start look: not the list or the tiles, and nothing searched (a search shows the list).</summary>
    private bool IsStart => _view == ViewStart && _query.Length == 0;

    /// <summary>The start: the one opened last first, then the others in their order; machines of JulOS without a connection get their "New" below.</summary>
    private void DefineStart(PageBody page)
    {
        var at = _facts.Opened.ToDictionary(o => o.Id, o => o.At);
        var rows = _list.Connections.ToList();
        var last = _facts.Opened.Select(o => rows.FirstOrDefault(r => r.Connection.Id == o.Id)).FirstOrDefault(r => r is not null);
        if (last is not null) { rows.Remove(last); rows.Insert(0, last); }
        if (rows.Count == 0 && _list.Machines.Count == 0)
        {
            page.Add(new EmptyState(Ic.Monitor, "rs.empty.title", "rs.empty.text", "/connections/new", "rs.new"));
            page.Add(new FormActions(Quick));
            return;
        }
        var all = rows.Count;
        if (all > StartShown) rows.RemoveRange(StartShown, all - StartShown);
        // a window of JulOS has no row at the top: the free ground holds what stands there in the app itself (a right click, a long press on a phone)
        List<MenuItem> ground = [MenuItem.Link("rs.view.list", "/connections?view=list", "list"), MenuItem.Link("rs.view.tiles", "/connections?view=tiles", "grid"), MenuItem.Link("settings.title", "/settings", "sliders")];
        if (_settings) ground.Add(MenuItem.Link("shell.admin", "/administration", "shield"));
        page.Add(new ContextMenu("desk", new Menu("rs.more", [.. ground]), new StartView(rows, at, _facts.Pictures, _list.Machines, all)));
        page.WithoutHead();
        page.HeadMenu(MenuItem.Link("rs.view.list", "/connections?view=list", "list"), MenuItem.Link("rs.view.tiles", "/connections?view=tiles", "grid"));
        page.TopBarSlot(StartTiles.HeadAction(new LinkButton("/connections/new?start=1", "rs.add_machine", ButtonKind.Primary) { IconName = Ic.Plus, Dialog = true }));
    }

    private bool Matches(ConnectionRow r) =>
        _query.Length == 0 || r.Connection.Name.Contains(_query, StringComparison.CurrentCultureIgnoreCase) || r.Connection.Address.Contains(_query, StringComparison.CurrentCultureIgnoreCase)
        || (r.MachineName?.Contains(_query, StringComparison.CurrentCultureIgnoreCase) ?? false) || r.Connection.Folder.Contains(_query, StringComparison.CurrentCultureIgnoreCase);

    private static void Actions(ref Html h, ConnectionRow r)
    {
        RowAction.Link(ref h, "/session/", r.Connection.Id, "", "rs.open", Ic.Monitor, RowKind.Main);
        RowAction.Link(ref h, "/connections/", r.Connection.Id, "", "rs.edit", Ic.Edit);
    }

    /// <summary>The delete is a small dialog over the list (decision 483, P3); without script the link is the page. No bin, it stays final (docs/DECISIONS.md 23).</summary>
    private static readonly MenuItem[] MoveItems =
    [
        MenuItem.Post("rs.move_up", "/connections/" + TableMenu<ConnectionRow>.IdMark + "/move", "up", false, ("dir", "up")),
        MenuItem.Post("rs.move_down", "/connections/" + TableMenu<ConnectionRow>.IdMark + "/move", Ic.Down, false, ("dir", "down")),
    ];

    private static readonly MenuItem[] OtherItems =
    [
        MenuItem.Link("rs.edit", "/connections/" + TableMenu<ConnectionRow>.IdMark, Ic.Edit),
        MenuItem.Link("rs.new_claude", "/connections/new?from=" + TableMenu<ConnectionRow>.IdMark + "&as=claude", "bot"),
        MenuItem.Link("rs.new_codex", "/connections/new?from=" + TableMenu<ConnectionRow>.IdMark + "&as=codex", "bot"),
        MenuItem.Link("rs.delete", "/connections/" + TableMenu<ConnectionRow>.IdMark + "/delete", Ic.Trash, danger: true, dialog: true),
    ];

    private static readonly TableMenu<ConnectionRow> FullMenu = new(static r => r.Connection.Id, [.. MoveItems, .. OtherItems]);

    /// <summary>While a search filter hides rows, "Move up/down" would swap with a row the person cannot see: the entries are left out then (the move works on the whole group).</summary>
    private static readonly TableMenu<ConnectionRow> FilteredMenu = new(static r => r.Connection.Id, OtherItems);

    private TableMenu<ConnectionRow> DeleteMenu => _query.Length > 0 ? FilteredMenu : FullMenu;

    public override void Define(PageBody page)
    {
        page.Title("rs.connections");
        if (!IsStart) page.Sub("rs.connections_sub");
        if (_problem is { } problem)
        {
            // every connection is in JulOS and it does not answer: an empty list would be wrong
            JulOsNotice(page, problem.Code);
            return;
        }
        if (_list.LastKnown) page.Add(new Notice("", new T("rs.last_known")));
        else if (_list.JulOsProblem is { } missing) JulOsNotice(page, missing);
        if (IsStart)
        {
            if (!_list.HostsKnown) page.Add(new Notice("", new T("rs.hosts_unknown")));
            if (_list.Unreadable > 0) page.Add(new Notice("warn", new Say("rs.unreadable", ("count", _list.Unreadable.ToString(System.Globalization.CultureInfo.InvariantCulture)))));
            DefineStart(page);
            return;
        }

        page.Add(new FilterBar("rs.connections", "/connections", [])
        {
            SearchValue = _query,
            SearchPlaceholderKey = "rs.search",
            SearchLabelKey = "rs.search",
            Views = new ViewSwitch("view", _view == ViewStart ? ViewList : _view, new ViewChoice(ViewStart, "rs.view.start", "monitor"), new ViewChoice(ViewList, "rs.view.list", "list"), new ViewChoice(ViewTiles, "rs.view.tiles", "grid")),
        });
        if (!_list.HostsKnown) page.Add(new Notice("", new T("rs.hosts_unknown")));
        if (_list.Unreadable > 0) page.Add(new Notice("warn", new Say("rs.unreadable", ("count", _list.Unreadable.ToString(System.Globalization.CultureInfo.InvariantCulture)))));

        // the last used ones come first; no "Move up/down" there, the order is by time
        if (_recent.Count > 0)
            page.Add(Rows(new TableGroups<ConnectionRow>([new TableGroup<ConnectionRow>("recent", _recent) { Head = new T("rs.recent"), Count = _recent.Count }]), FolderColumns, "rs.recent", FilteredMenu));

        var shown = _list.Connections.Where(Matches).ToList();
        // a person who files connections in folders gets the list by folder (the machine stands in the second line); without any folder it is by machine as before
        if (_list.Connections.Any(r => r.Connection.Folder.Length > 0)) { DefineByFolder(page, shown); return; }
        var byMachine = shown.Where(r => r.MachineName is not null).GroupBy(r => (r.Connection.HostId, r.MachineName)).OrderBy(g => g.Key.MachineName, StringComparer.CurrentCultureIgnoreCase).ToList();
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
            if (_query.Length == 0) page.Add(new FormActions(Quick));
            return;
        }
        if (groups.Count > 0) page.Add(Rows(new TableGroups<ConnectionRow>(groups), Columns, "rs.connections", DeleteMenu));
        if (own.Count > 0)
        {
            // "with an address of their own" says something only beside machines; without any the list is simply the list
            var alone = groups.Count == 0 && _list.Machines.Count == 0 && _list.Connections.All(r => r.MachineName is null);
            var table = Rows(own, Columns, alone ? "rs.connections" : "rs.own_address", DeleteMenu);
            if (alone) page.Add(table); else page.Add(new Card("rs.own_address", table));
        }
        page.Add(new ActionBar(null, null, Quick, new LinkButton("/connections/new", "rs.new", ButtonKind.Primary) { IconName = Ic.Plus }) { Pill = true, InHeadWide = true });
    }

    /// <summary>What keeps JulOS from adding its connections, with the way to connect it when that is what helps.</summary>
    private static void JulOsNotice(PageBody page, string code)
    {
        var link = code is "julos.missing" or "julos.scope" or "julos.denied";
        page.Add(new Notice(link ? "warn" : "danger", new T("err." + code)));
        if (link) page.Add(new FormActions(new LinkButton("/settings/connect", "rs.connect_julos", ButtonKind.Quiet) { IconName = Ic.Key }));
    }

    /// <summary>A table of connections, as a list or as tiles, as the switch says.</summary>
    private Table<ConnectionRow> Rows(List<ConnectionRow> rows, Column<ConnectionRow>[] columns, string labelKey, TableMenu<ConnectionRow>? menu) =>
        new(rows, _view == ViewTiles ? TileColumns : columns, "rs.empty.title") { LabelKey = labelKey, Actions = Actions, RowMenu = menu, Variant = _view == ViewTiles ? ListVariant.Tiles : null };

    private Table<ConnectionRow> Rows(TableGroups<ConnectionRow> groups, Column<ConnectionRow>[] columns, string labelKey, TableMenu<ConnectionRow>? menu) =>
        new(groups, _view == ViewTiles ? TileColumns : columns, "rs.empty.title") { LabelKey = labelKey, Actions = Actions, RowMenu = menu, Variant = _view == ViewTiles ? ListVariant.Tiles : null };

    /// <summary>The list by folder: one group per folder (A to Z), the connections without one last; the machines that have no connection yet stay below, each with its "New" link.</summary>
    private void DefineByFolder(PageBody page, List<ConnectionRow> shown)
    {
        var groups = new List<TableGroup<ConnectionRow>>();
        foreach (var g in shown.Where(r => r.Connection.Folder.Length > 0).GroupBy(r => r.Connection.Folder, StringComparer.CurrentCultureIgnoreCase).OrderBy(g => g.Key, StringComparer.CurrentCultureIgnoreCase))
            groups.Add(new TableGroup<ConnectionRow>(g.First().Connection.Folder, g.ToList()) { Count = g.Count() });
        var loose = shown.Where(r => r.Connection.Folder.Length == 0).ToList();
        if (loose.Count > 0) groups.Add(new TableGroup<ConnectionRow>("-", loose) { Head = new T("rs.no_folder"), Count = loose.Count });
        var free = _list.Machines.OrderBy(m => m.Name, StringComparer.CurrentCultureIgnoreCase).Where(m => _query.Length == 0 || m.Name.Contains(_query, StringComparison.CurrentCultureIgnoreCase)).ToList();
        if (groups.Count == 0 && free.Count == 0) { page.Add(new EmptyState(Ic.Search, "rs.none.title", "rs.none.text")); return; }
        if (groups.Count > 0) page.Add(Rows(new TableGroups<ConnectionRow>(groups), FolderColumns, "rs.connections", DeleteMenu));
        if (free.Count > 0)
            page.Add(Rows(new TableGroups<ConnectionRow>([.. free.Select(m => { var agent = m.Agent?.Online; return new TableGroup<ConnectionRow>(m.Name, []) { Count = 0, Actions = (ref Html h) => MachineHead(ref h, m.Id, agent) }; })]), FolderColumns, "rs.machines_free", null));
        page.Add(new ActionBar(null, null, Quick, new LinkButton("/connections/new", "rs.new", ButtonKind.Primary) { IconName = Ic.Plus }) { Pill = true, InHeadWide = true });
    }

    /// <summary>The right of a machine's head: whether its agent is connected, and the link that adds a connection to it.</summary>
    private static void MachineHead(ref Html h, Guid host, bool? agentOnline)
    {
        if (agentOnline is { } on) Badge.Write(ref h, on ? "rs.agent.online" : "rs.agent.offline", on ? "ok" : "no");
        RowAction.Link(ref h, "/connections/new?host=", host, "", "rs.new_here", Ic.Plus, RowKind.Main);     // Main: a phone hides the quiet ones, and this is the only way to a connection for this machine
    }
}

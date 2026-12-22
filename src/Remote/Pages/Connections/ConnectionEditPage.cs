using Base.Core;
using Base.Ui;
using Remote.Integrations.JulOs;

namespace Remote.Connections;

/// <summary>
/// One connection as a form. The connection is read with its version; the form posts the version back, so a change made elsewhere meanwhile is refused (<c>connections.conflict</c>) and not overwritten. A stored secret is never shown: a word says it is
/// there, an empty field keeps it. The kind cannot be changed; "Open" leads to the session, "Delete" to the question before it.
/// </summary>
[Page("/connections/{id:guid}", RemotePermissions.Use, MaxBody = 32 * 1024)]
[Budget(Calls = 3, Trips = 5, Ms = 400)]       // PERF-02: the connection and the list of machines may come from JulOS over the network
public sealed class ConnectionEditPage(ReadConnection read, ListConnections list, SaveConnection save) : Page
{
    private ConnectionRow? _row;
    private IReadOnlyList<HostRow> _machines = [];
    private IReadOnlyList<string> _folders = [];

    public override async ValueTask Load(PageContext c)
    {
        var id = c.RouteGuid("id") ?? Guid.Empty;
        var result = await c.Run(read, id);
        if (!result.Ok) { c.Fail(result.Error!); return; }
        _row = result.Value;
        if (_row.Quick) { c.Fail(Error.NotFound()); return; }       // a quick connection is not saved: there is nothing to change
        var all = await c.Run(list, default);
        if (all.Ok) _folders = ConnectionForm.FoldersOf(all.Value.Connections);
        if (all.Ok) _machines = [.. all.Value.Machines, .. all.Value.Connections.Where(r => r.Connection.HostId is not null && r.MachineName is not null).DistinctBy(r => r.Connection.HostId).Select(r => new HostRow(r.Connection.HostId!.Value, r.MachineName!, null, null, null))];
    }

    public override async ValueTask<PageResult> Post(PageContext c, FormData form)
    {
        await Load(c);
        if (c.Error is not null || _row is null) return PageResult.Fail(c.Error ?? Error.NotFound());
        var id = _row.Connection.Id;
        long.TryParse(form.Get("version"), out var version);
        // the kind is the stored one, whatever the form says; sound, speed and resolution are fields of the form and of the session menu (decision 22): both write the stored values
        var input = ConnectionForm.Read(form, id, version) with { Kind = _row.Connection.Kind };
        var result = await c.Run(save, input);
        return result.Ok ? PageResult.Redirect("/connections", "rs.hint.saved") : PageResult.From(result.Error!);
    }

    public override void Define(PageBody page)
    {
        if (_row is null) return;
        var c = _row.Connection;
        page.TitleOf(c.Name).Back("/connections").Layout("narrow stack");
        page.Add(new El(Tag.Div,
            new LinkButton("/session/" + c.Id, "rs.open", ButtonKind.Primary) { IconName = Ic.Monitor },
            new LinkButton($"/connections/{c.Id}/delete", "rs.delete", ButtonKind.QuietDanger) { IconName = Ic.Trash, Dialog = true }).Class("form-actions"));
        if (c.Kind == ConnectionKinds.Ssh)
            page.Add(new El(Tag.Div,
                new LinkButton($"/connections/new?from={c.Id}&as=claude", "rs.new_claude", ButtonKind.Quiet) { IconName = "bot" },
                new LinkButton($"/connections/new?from={c.Id}&as=codex", "rs.new_codex", ButtonKind.Quiet) { IconName = "bot" }).Class("form-actions"));
        page.Add(ConnectionForm.Build($"/connections/{c.Id}", c.Kind, _row, _row.Version, _machines, null, Form, _folders));
    }
}

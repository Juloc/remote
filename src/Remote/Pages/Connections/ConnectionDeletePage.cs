using Base.Core;
using Base.Ui;

namespace Remote.Connections;

/// <summary>The question before a connection is deleted for good (DIALOG-01): the button names the action, cancel leads back. The stored login goes with it. The connection is read for the person only (it is in their vault), so another's is 404.</summary>
[Page("/connections/{id:guid}/delete", RemotePermissions.Use, MaxBody = 4096)]
[Budget(Calls = 3, Trips = 4, Ms = 400)]       // PERF-02: the connection may come from JulOS over the network
public sealed class ConnectionDeletePage(ReadConnection read, DeleteConnection delete) : Page
{
    private ConnectionRow? _row;

    public override async ValueTask Load(PageContext c)
    {
        var result = await c.Run(read, c.RouteGuid("id") ?? Guid.Empty);
        if (!result.Ok) { c.Fail(result.Error!); return; }
        _row = result.Value;
        if (_row.Quick) c.Fail(Error.NotFound());
    }

    public override async ValueTask<PageResult> Post(PageContext c, FormData form)
    {
        var result = await c.Run(delete, c.RouteGuid("id") ?? Guid.Empty);
        return result.Ok ? PageResult.Redirect("/connections", "rs.hint.deleted") : PageResult.From(result.Error!);
    }

    public override void Define(PageBody page)
    {
        var c = _row?.Connection;
        page.Title("rs.delete").AddDialog(new Confirm("rs.delete_title", "rs.delete_text", "name", c?.Name ?? "", "rs.delete", $"/connections/{c?.Id}/delete", $"/connections/{c?.Id}") { IconName = Ic.Trash, TitleValues = [("name", c?.Name ?? "")] });
    }
}

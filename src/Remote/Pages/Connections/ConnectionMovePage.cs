using Base.Core;
using Base.Ui;

namespace Remote.Connections;

/// <summary>
/// What "Move up" and "Move down" of a row post (the form carries <c>dir</c>, <c>up</c> or <c>down</c>, and the token, SEC-04): the connection swaps places with its neighbour in its group and the list comes back. Only the person's own connection is found
/// (it is read from their vault); it takes no get.
/// </summary>
[Page("/connections/{id:guid}/move", RemotePermissions.Use, PostOnly = true, MaxBody = 4096)]
[Budget(Calls = 3, Trips = 3, Ms = 400)]       // PERF-02: the list is read from JulOS over the network; the trips grow with the size of the group (one read each, one write for each place that changes), at most 50 connections
public sealed class ConnectionMovePage(MoveConnection move) : Page
{
    public override ValueTask Load(PageContext c) => ValueTask.CompletedTask;

    public override void Define(PageBody page) { }

    public override async ValueTask<PageResult> Post(PageContext c, FormData form)
    {
        var result = await c.Run(move, new MoveInput(c.RouteGuid("id") ?? Guid.Empty, form.Get("dir") == "up" ? -1 : form.Get("dir") == "down" ? 1 : 0));
        return result.Ok ? PageResult.Redirect("/connections") : PageResult.From(result.Error!);
    }
}

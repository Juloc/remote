using Base.Core;
using Base.Ui;

namespace Remote.Sessions;

/// <summary>
/// The open machines side by side (docs/PLAN-TABS.md): a strip of tabs over frames of this server's own session pages, so switching loads nothing and every machine stays connected. The script keeps which are open;
/// the page itself knows none and asks no service. Without script it is the way back to the connections, whose links lead to the sessions one by one (PAGE-01).
/// </summary>
[Page("/sessions", RemotePermissions.Use, Workspace = Workspace.Remote)]
public sealed class SessionsPage : Page
{
    public override ValueTask Load(PageContext c) => ValueTask.CompletedTask;

    public override void Define(PageBody page)
    {
        page.Title("rs.tabs.title").Back("/connections");
        page.Add(new SpriteRoot(new El(Tag.Div, new WorkspaceStart(Workspace.Remote, links: [new WorkspaceLink("/connections", new T("rs.back_list"))])).Class("rs-tabs")));
        page.Add(new SessionTexts());
    }
}

/// <summary>
/// Who may frame what, for <see cref="SessionsPage"/> only (SEC-02): that page frames this server and nothing else, and the connections and the sessions may be framed by this server. Decided by the path and by what the
/// browser says of the request (<c>Sec-Fetch-Dest</c>, <c>Sec-Fetch-Site</c>, which no page can write); every other page stays as the base has it.
/// </summary>
internal static class TabFrames
{
    public static Task Allow(HttpContext ctx, RequestDelegate next)
    {
        var path = ctx.Request.Path;
        if (path == "/sessions")
        {
            ctx.Items[Base.Service.SecurityHeaders.FrameSrcKey] = Array.Empty<string>();
            ctx.Items[Base.Service.SecurityHeaders.FrameSelfKey] = true;
        }
        else if ((path.StartsWithSegments("/session") || path.StartsWithSegments("/connections"))
                 && ctx.Request.Headers["Sec-Fetch-Dest"] == "iframe" && ctx.Request.Headers["Sec-Fetch-Site"] == "same-origin")
        {
            ctx.Items[Base.Service.SecurityHeaders.OwnPlaceKey] = true;
        }

        return next(ctx);
    }
}

using Base.Core;
using Base.Service;
using Base.Ui;
using Remote.Connections;
using Remote.Vault;
using BasePermissions = Base.Accounts.BasePermissions;

namespace Remote.Sessions;

/// <summary>
/// The picture of an RDP or VNC session (PAGE-01: the first of the workspaces, "a remote picture"). Without script the page is the base's notice that a picture needs script, with the way back to the connections; with script the module beside it
/// (<c>SessionPage.js</c>) opens the session: it asks <c>/api/remote/ticket</c> for the one-time ticket, opens the WebSocket of the screen with it and draws what the server sends. The page holds only what the script needs to begin (the id, the kind, whether a
/// login must be typed, the name): <b>never an address or a secret</b>. A terminal connection leads to <see cref="TerminalPage"/>.
/// </summary>
[Page("/session/{id:guid}", RemotePermissions.Use, Workspace = Workspace.Remote)]
[Budget(Calls = 1, Trips = 1, Ms = 400)]       // PERF-02: the connection comes from the vault of JulOS over the network
public sealed class SessionPage(ReadConnection read, VaultAddress vault) : Page
{
    private ConnectionRow? _row;
    private Guid _person;
    private bool _settings;          // may change the installation: a refused machine can be allowed from the message

    public override async ValueTask Load(PageContext c)
    {
        var result = await c.Run(read, c.RouteGuid("id") ?? Guid.Empty);
        if (!result.Ok) { c.Fail(result.Error!); return; }
        _row = result.Value;
        _person = c.Caller!.UserId;
        _settings = c.Allows(BasePermissions.Settings);
        if (_row.Connection.Kind == ConnectionKinds.Ssh) c.Redirect($"/session/{_row.Connection.Id}/terminal");
    }

    public override void Define(PageBody page)
    {
        if (_row is null) return;
        page.TitleOf(_row.Connection.Name).Back("/connections");
        page.Add(SessionFrame.For(_row, Workspace.Remote, vault.Sources.FirstOrDefault(), _person, _settings));
        page.Add(new SessionBar());          // the look of the session's bar, phone view, files and clipboard (the script builds them)
        page.Add(new SessionPhone());
        page.Add(new SessionFiles());
        page.Add(new SessionClipboard());
        page.Add(new SessionTexts());
        if (vault.Sources.Count > 0) page.Add(new VaultTexts());
    }
}

/// <summary>
/// The terminal of an SSH session (the workspace "a terminal"), the same as <see cref="SessionPage"/> with the terminal of the browser (xterm) in place of the picture. A connection that is no terminal leads to the picture.
/// </summary>
[Page("/session/{id:guid}/terminal", RemotePermissions.Use, Workspace = Workspace.Terminal)]
[Budget(Calls = 1, Trips = 1, Ms = 400)]       // PERF-02: the connection comes from the vault of JulOS over the network
public sealed class TerminalPage(ReadConnection read, VaultAddress vault) : Page
{
    private ConnectionRow? _row;
    private Guid _person;
    private bool _settings;          // may change the installation: a refused machine can be allowed from the message

    public override async ValueTask Load(PageContext c)
    {
        var result = await c.Run(read, c.RouteGuid("id") ?? Guid.Empty);
        if (!result.Ok) { c.Fail(result.Error!); return; }
        _row = result.Value;
        _person = c.Caller!.UserId;
        _settings = c.Allows(BasePermissions.Settings);
        if (_row.Connection.Kind != ConnectionKinds.Ssh) c.Redirect($"/session/{_row.Connection.Id}");
    }

    public override void Define(PageBody page)
    {
        if (_row is null) return;
        page.TitleOf(_row.Connection.Name).Back("/connections");
        page.Add(SessionFrame.For(_row, Workspace.Terminal, vault.Sources.FirstOrDefault(), _person, _settings));
        page.Add(new SessionBar());          // the look of the session's bar, phone view, files and clipboard (the script builds them)
        page.Add(new SessionPhone());
        page.Add(new SessionFiles());
        page.Add(new SessionClipboard());
        page.Add(new SessionTexts());
        if (vault.Sources.Count > 0) page.Add(new VaultTexts());
    }
}

/// <summary>The element the script takes over: its first state (what shows without script) and the few facts the script begins with, as data attributes (SEC-02: no inline script, no inline style).</summary>
internal static class SessionFrame
{
    /// <summary>
    /// With a vault address (the installation's setting, decision 10) the page also carries what the vault's popover begins with: the vault's origin, the host and port the items are matched against and the item the person chose for this connection (an id only) and the id of the signed-in person (not secret): the vault in the browser is bound to that person, so another person in the same browser profile does not get it.
    /// The host is a name or address the person typed or JulOS lists, no secret; without a vault address none of it is written.
    /// </summary>
    public static IComponent For(ConnectionRow row, Workspace workspace, string? vault, Guid person, bool settings)
    {
        var c = row.Connection;
        // a login is typed on the page when the connection asks each time or holds none (a VNC server may have no password at all, so it asks only when told to)
        var typed = c.AskEachTime || (!c.HasSecret && c.Kind != ConnectionKinds.Vnc);
        var frame = new El(Tag.Div, new WorkspaceStart(workspace, links: row.Quick ? [new WorkspaceLink("/connections", new T("rs.back_list"))] : [new WorkspaceLink("/connections", new T("rs.back_list")), new WorkspaceLink($"/connections/{c.Id}", new T("rs.edit"))]))
            .Class("rs-session")
            .Set(Attr.Data("id"), c.Id.ToString()).Set(Attr.Data("quick"), row.Quick ? "1" : "0").Set(Attr.Data("person"), person.ToString()).Set(Attr.Data("kind"), c.Kind).Set(Attr.Data("name"), c.Name)
            .Set(Attr.Data("colour"), ConnectionMark.ColourOf(c).ToString(System.Globalization.CultureInfo.InvariantCulture)).Set(Attr.Data("label"), ConnectionMark.LabelOf(c))
            .Set(Attr.Data("sign"), ConnectionMark.SignOf(c.Kind, c.Icon)).Set(Attr.Data("quick"), row.Quick ? "1" : "0")
            .Set(Attr.Data("ask"), typed ? "1" : "0").Set(Attr.Data("settings"), settings ? "1" : "0").Set(Attr.Data("user"), c.User).Set(Attr.Data("domain"), c.Domain)
            .Set(Attr.Data("resolution"), c.Resolution).Set(Attr.Data("layout"), KeyboardLayouts.ClientKey(c.Layout)).Set(Attr.Data("us"), c.Layout == "en-us" ? "1" : "0").Set(Attr.Data("notes"), c.Notes).Set(Attr.Data("sound"), c.Sound ? "1" : "0").Set(Attr.Data("performance"), c.Performance ? "1" : "0").Set(Attr.Data("program"), c.Program).Set(Attr.Data("work-dir"), c.WorkDir)
            .Set(Attr.Data("machine"), c.HostId is null ? "0" : "1");       // only whether a machine of JulOS stands behind it: the window bar asks its agent
        if (string.IsNullOrEmpty(vault)) return new SpriteRoot(frame);
        var host = c.Address.Length > 0 ? c.Address : row.MachineHost ?? row.MachineName ?? "";
        return new SpriteRoot(frame.Set(Attr.Data("vault"), vault).Set(Attr.Data("host"), host).Set(Attr.Data("port"), c.Port.ToString(System.Globalization.CultureInfo.InvariantCulture))
            .Set(Attr.Data("vault-item"), c.VaultItem ?? "").Set(Attr.Data("vault-person"), person.ToString()));
    }
}

/// <summary>The server knows the icon sprite only while it writes, so the root gets its address (and the pack) here; the page script draws every icon from that sprite through the base's <c>dom.js</c>.</summary>
internal sealed class SpriteRoot(El root) : IComponent
{
    public void Write(ref Html h)
    {
        root.Set(Attr.Data("icons"), h.Icons.File);
        if (h.Icons.Filled) root.Set(Attr.Data("pack"), "filled");
        root.Write(ref h);
    }
}

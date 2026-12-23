using System.Globalization;
using Base.Ui;
using Remote.Integrations.JulOs;

namespace Remote.Connections;

/// <summary>
/// The start of Remote (the approved look, part 5): the machine used last stands large with its last picture and "Continue", the others small beside it (from six on in two columns); on a phone the large one and rows below. A click anywhere on a
/// tile opens the session, a right click (or the "⋯") holds the rest. A machine without a picture shows its mark large. A stopgap with its own sheet (ConnectionsPage.css): the base has no tile with a picture yet (CODE-07).
/// </summary>
internal sealed class StartView(IReadOnlyList<ConnectionRow> rows, IReadOnlyDictionary<Guid, DateTimeOffset> opened, IReadOnlyDictionary<Guid, long> pictures, IReadOnlyList<HostRow> free, int total) : IComponent
{
    public void Write(ref Html h)
    {
        var rest = rows.Count - 1;
        h.Open(Tag.Div); h.Class("st"u8);
        if (rest < 1) h.Class("st-one"u8); else if (rest < 5) h.Class("st-few"u8); else h.Class("st-many"u8);
        if (rows.Count > 0) Tile(ref h, rows[0], big: true);
        if (rest > 0)
        {
            h.Open(Tag.Div); h.Class("st-rest"u8);
            for (var i = 1; i < rows.Count; i++) Tile(ref h, rows[i], big: false);
            h.Close(Tag.Div);
        }
        h.Close(Tag.Div);
        if (free.Count == 0 && total <= rows.Count) return;
        h.Open(Tag.Div); h.Class("st-free"u8);
        if (total > rows.Count) new LinkButton("/connections?view=list", "rs.all_machines", ButtonKind.Neutral) { IconName = "list", Words = [("count", total.ToString(CultureInfo.InvariantCulture))] }.Write(ref h);
        foreach (var m in free) new LinkButton("/connections/new?host=" + m.Id.ToString("D"), "rs.new_here_named", ButtonKind.Neutral) { IconName = Ic.Plus, Words = [("name", m.Name)] }.Write(ref h);
        h.Close(Tag.Div);
    }

    private void Tile(ref Html h, ConnectionRow r, bool big)
    {
        var c = r.Connection;
        var id = c.Id.ToString("D");
        MenuItem[] items =
        [
            MenuItem.Link("rs.open", "/session/" + id, Ic.Monitor),
            MenuItem.Link("rs.edit", "/connections/" + id, Ic.Edit),
            .. r.Quick ? [] : (MenuItem[])[
                MenuItem.Post("rs.move_up", "/connections/" + id + "/move", "up", false, ("dir", "up")),
                MenuItem.Post("rs.move_down", "/connections/" + id + "/move", Ic.Down, false, ("dir", "down")),
                MenuItem.Link("rs.delete", "/connections/" + id + "/delete", Ic.Trash, danger: true, dialog: true)],
        ];
        var host = new Markup((ref Html h) =>
        {
            h.Open(Tag.A); h.Class("st-tile"u8); if (big) h.Class("st-big"u8); h.SetUrl(Attr.Href, "/session/", c.Id);
            h.Open(Tag.Span); h.Class("st-pic"u8);
            if (pictures.TryGetValue(c.Id, out var taken))
            {
                h.Open(Tag.Img); h.Set(Attr.Src, "/api/remote/picture/" + id + "?v=" + taken.ToString(CultureInfo.InvariantCulture)); h.Set(Attr.Alt, "");
            }
            else ConnectionMark.WriteLarge(ref h, c);
            h.Close(Tag.Span);
            h.Open(Tag.Span); h.Class("st-cap"u8);
            ConnectionMark.WriteLarge(ref h, c);
            h.Open(Tag.Span); h.Class("st-name"u8);
            h.Open(Tag.Strong); h.Text(c.Name); h.Close(Tag.Strong);
            h.Open(Tag.Small);
            if (big && opened.TryGetValue(c.Id, out var at)) h.Stamp(at);
            else h.T("rs.tile." + c.Kind);
            h.Close(Tag.Small);
            h.Close(Tag.Span);
            if (big) { h.Open(Tag.Span); h.Class("btn primary st-go"u8); Icon.Write(ref h, "play"); h.T("rs.continue"); h.Close(Tag.Span); }
            h.Close(Tag.Span);
            h.Close(Tag.A);
        });
        new ContextMenu("app", new Menu("rs.more", items), host) { Class = big ? "st-item st-item-big" : "st-item" }.Write(ref h);
    }
}

/// <summary>A few lines of markup as a part, for a host of the base's context menu (the base has one of its own that an app cannot reach).</summary>
internal sealed class Markup(Markup.Body write) : IComponent
{
    public delegate void Body(ref Html h);

    public void Write(ref Html h) => write(ref h);
}

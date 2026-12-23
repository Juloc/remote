using System.Globalization;
using Base.Ui;
using Remote.Integrations.JulOs;

namespace Remote.Connections;

/// <summary>
/// The start of Remote (the approved look, part 5): the machine used last stands large with its last picture and "Continue", the others small beside it; a click on a tile opens the session, a right click (or the "⋯") holds the rest. The
/// tiles are the base's <see cref="PictureTiles"/>; this part gives them the connections.
/// </summary>
internal sealed class StartView(IReadOnlyList<ConnectionRow> rows, IReadOnlyDictionary<Guid, DateTimeOffset> opened, IReadOnlyDictionary<Guid, long> pictures, IReadOnlyList<HostRow> free, int total) : IComponent
{
    public void Write(ref Html h)
    {
        var below = new List<IComponent>();
        if (total > rows.Count) below.Add(new LinkButton("/connections?view=list", "rs.all_machines", ButtonKind.Neutral) { IconName = "list", Words = [("count", total.ToString(CultureInfo.InvariantCulture))] });
        foreach (var m in free) below.Add(new LinkButton("/connections/new?host=" + m.Id.ToString("D"), "rs.new_here_named", ButtonKind.Neutral) { IconName = Ic.Plus, Words = [("name", m.Name)] });
        new PictureTiles([.. rows.Select(Tile)], "rs.continue") { Below = below }.Write(ref h);
    }

    private PictureTile Tile(ConnectionRow r)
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
        return new PictureTile("/session/" + id, c.Name, ConnectionMark.Large(c), new Menu("rs.more", items))
        {
            Picture = pictures.TryGetValue(c.Id, out var taken) ? "/api/remote/picture/" + id + "?v=" + taken.ToString(CultureInfo.InvariantCulture) : null,
            LineKey = "rs.tile." + c.Kind,
            At = opened.TryGetValue(c.Id, out var at) ? at : null,
        };
    }
}

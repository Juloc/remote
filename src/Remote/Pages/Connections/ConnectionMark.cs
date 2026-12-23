using Base.Ui;

namespace Remote.Connections;

/// <summary>What the base's <see cref="ServerMark"/> shows for a connection: the key is its id, the sign the icon the person chose, else a terminal or a screen; colour and label are the person's when chosen.</summary>
internal static class ConnectionMark
{
    public static string SignOf(string kind, string icon) => ConnectionRules.IconOf(icon) is { Length: > 0 } own ? own : kind == ConnectionKinds.Ssh ? "terminal" : "monitor";

    private static int? Chosen(Connection c) => c.Colour.Length == 1 ? c.Colour[0] - '0' : null;

    public static int ColourOf(Connection c) => ServerMark.ColourOf(c.Id.ToString("D"), Chosen(c));

    public static string LabelOf(Connection c) => c.Mark.Length > 0 ? c.Mark : ServerMark.LabelOf(c.Name, c.Label);

    public static void Write(ref Html h, Connection c) => ServerMark.Write(ref h, c.Id.ToString("D"), c.Name, SignOf(c.Kind, c.Icon), Chosen(c), LabelOf(c), small: true);

    /// <summary>The full-size mark as a part (the start page: the tiles give the size).</summary>
    public static ServerMark Large(Connection c) => new(c.Id.ToString("D"), c.Name, SignOf(c.Kind, c.Icon)) { Colour = Chosen(c), Label = LabelOf(c) };
}

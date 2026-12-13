namespace Remote.Connections;

/// <summary>
/// The order of the connections: by the position the person set (a connection without one comes after those with one), then by name. "Move up" and "Move down" swap a connection with its neighbour in its own group, the group being what the list shows
/// together: the folder when any connection has one, else the machine (the connections with an address of their own are one group). Only the person's own connections are looked at: the list is read from the person's own vault.
/// </summary>
public static class ConnectionOrder
{
    public static IOrderedEnumerable<ConnectionRow> Sort(IEnumerable<ConnectionRow> rows) =>
        rows.OrderBy(r => r.Connection.Position ?? int.MaxValue).ThenBy(r => r.Connection.Name, StringComparer.CurrentCultureIgnoreCase).ThenBy(r => r.Connection.Id);

    /// <summary>Whether two connections stand in one group of the list.</summary>
    public static bool SameGroup(Connection a, Connection b, bool byFolder) =>
        byFolder ? string.Equals(a.Folder, b.Folder, StringComparison.CurrentCultureIgnoreCase) : a.HostId == b.HostId;

    /// <summary>
    /// The positions that change when connection <paramref name="id"/> moves one place (<paramref name="direction"/> -1 up, +1 down) in its group: the whole group is numbered 1, 2, 3 in the new order, and only the connections whose position
    /// is not that already are returned. Empty at the top or the bottom, and null when the connection is not among <paramref name="all"/> (not the person's own).
    /// </summary>
    public static IReadOnlyList<(Guid Id, int Position)>? Move(IReadOnlyList<ConnectionRow> all, Guid id, int direction)
    {
        var me = all.FirstOrDefault(r => r.Connection.Id == id);
        if (me is null) return null;
        var byFolder = all.Any(r => r.Connection.Folder.Length > 0);
        var group = Sort(all.Where(r => SameGroup(r.Connection, me.Connection, byFolder))).Select(r => r.Connection).ToList();
        var from = group.FindIndex(c => c.Id == id);
        var to = from + (direction < 0 ? -1 : 1);
        if (to < 0 || to >= group.Count) return [];
        (group[from], group[to]) = (group[to], group[from]);
        var changes = new List<(Guid, int)>();
        for (var i = 0; i < group.Count; i++)
            if (group[i].Position != i + 1) changes.Add((group[i].Id, i + 1));
        return changes;
    }
}

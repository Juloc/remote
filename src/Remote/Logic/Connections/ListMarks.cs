using System.Collections.Concurrent;
using Base.Ui;
using Remote.Integrations.JulOs;

namespace Remote.Connections;

/// <summary>
/// The letters of the marks of a person's list, made together so that no two machines have the same ones (<see cref="ServerMark.LabelsOf"/>, docs/DECISIONS.md 53). The order is the one they were made in (their ids are in time), so moving a row
/// or adding a machine changes no letters of the others. Kept in memory for the pages that read one connection only.
/// </summary>
internal sealed class ListMarks
{
    private const int MaxPersons = 200;
    private sealed record Known(string Name, string Label, string Mark);
    private readonly ConcurrentDictionary<(string Hub, string Sub), Dictionary<Guid, Known>> _lists = new();

    private static (string, string) KeyOf(JulOsAccess a) => (a.BaseUrl, a.Sub);

    /// <summary>The rows with their marks, and what they are for later. Without all of JulOS's (it does not answer) the marks known already stay.</summary>
    public List<ConnectionRow> Of(JulOsAccess access, List<ConnectionRow> rows)
    {
        if (rows.Count > 0 && rows.All(r => Knows(access, r.Connection)) && _lists[KeyOf(access)].Count >= rows.Count) return [.. rows.Select(r => r with { Connection = Put(access, r.Connection) })];
        var inTime = rows.OrderBy(r => r.Connection.Id).ToList();
        var labels = ServerMark.LabelsOf([.. inTime.Select(r => (r.Connection.Name, (string?)r.Connection.Label))]);
        var made = new Dictionary<Guid, Known>();
        for (var i = 0; i < labels.Count; i++) made[inTime[i].Connection.Id] = new Known(inTime[i].Connection.Name, inTime[i].Connection.Label, labels[i]);
        if (_lists.Count >= MaxPersons && !_lists.ContainsKey(KeyOf(access))) _lists.Clear();
        _lists[KeyOf(access)] = made;
        return [.. rows.Select(r => r with { Connection = Put(access, r.Connection) })];
    }

    public bool Knows(JulOsAccess access, Connection c) => _lists.TryGetValue(KeyOf(access), out var list) && list.TryGetValue(c.Id, out var k) && k.Name == c.Name && k.Label == c.Label;

    public Connection Put(JulOsAccess access, Connection c) =>
        _lists.TryGetValue(KeyOf(access), out var list) && list.TryGetValue(c.Id, out var k) && k.Name == c.Name && k.Label == c.Label ? c with { Mark = k.Mark } : c;
}

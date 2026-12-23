namespace Remote.Sessions;

/// <summary>A size of a machine in bytes and how full it is (0 to 100, as <c>df</c> counts: of what can be used). <see cref="Name"/>: where a disk is mounted; empty for the memory.</summary>
public sealed record LoadSize(string Name, long Used, long Total, int Percent);

/// <summary>
/// How busy the machine of a connection is, for the person who is connected to it. A part that is not known is null, never made up; <see cref="Available"/> false: nothing is known (no agent and no terminal to ask over). Host names,
/// addresses and network data of the source never get here.
/// </summary>
/// <param name="Cpu">Percent. From the agent the mean number of waiting programs of the last minute over the cores (<see cref="CpuMean"/>), over SSH what the processor did just now.</param>
public sealed record MachineLoad(bool Available, int? Cpu = null, int? Cores = null, bool CpuMean = false, LoadSize? Ram = null, IReadOnlyList<LoadSize>? Disks = null)
{
    public static readonly MachineLoad None = new(false);

    public const int MaxDisks = 12, MaxName = 80;

    /// <summary>The load with its parts; none of them known is <see cref="None"/>. Two places with exactly the same numbers are one disk (a container has its own root on the disk of a folder): the first counts.</summary>
    public static MachineLoad Of(int? cpu, int? cores, bool mean, LoadSize? ram, IReadOnlyList<LoadSize> disks) =>
        cpu is null && ram is null && disks.Count == 0 ? None : new(true, cpu, cores, cpu is not null && mean, ram, [.. disks.OrderBy(d => d.Name != "/").ThenBy(d => d.Name, StringComparer.Ordinal).DistinctBy(d => (d.Used, d.Total)).Take(MaxDisks)]);

    public static int Percent(double part, double whole) => whole > 0 ? (int)Math.Clamp(Math.Round(part / whole * 100), 0, 100) : 0;

    /// <summary>The name of a disk as it may be shown: no control characters, not longer than <see cref="MaxName"/>.</summary>
    public static string Clean(string name)
    {
        var text = string.Concat(name.Where(c => !char.IsControl(c)));
        return text.Length > MaxName ? text[..MaxName] : text;
    }
}

/// <summary>Whose load is asked for.</summary>
public sealed record LoadQuery(Guid Connection);

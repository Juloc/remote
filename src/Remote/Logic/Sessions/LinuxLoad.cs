using System.Globalization;

namespace Remote.Sessions;

/// <summary>
/// The load of a Linux machine read over the SSH connection of an open terminal, in a channel of its own beside the shell (docs/DECISIONS.md 54): it only reads <c>/proc</c> and <c>df</c> of the local file systems, writes nothing, and stands neither
/// in the terminal nor in its history. The answer is foreign text: only numbers of the expected form are taken, everything else is left out.
/// </summary>
public static class LinuxLoad
{
    public static readonly TimeSpan Timeout = TimeSpan.FromSeconds(6);

    // two looks at the processor 0.4 s apart give what it does now; -l leaves network drives out (a dead one would hold the command)
    public const string Command = "LC_ALL=C sh -c 'echo \"#stat\"; head -n 1 /proc/stat; sleep 0.4 2>/dev/null || sleep 1; head -n 1 /proc/stat; echo \"#cores\"; grep -c ^processor /proc/cpuinfo; "
        + "echo \"#mem\"; grep -E \"^(MemTotal|MemFree|MemAvailable):\" /proc/meminfo; echo \"#df\"; df -kPTl 2>/dev/null || df -kPT 2>/dev/null' 2>/dev/null";

    private static readonly HashSet<string> RealFs = new(StringComparer.Ordinal)
        { "ext2", "ext3", "ext4", "xfs", "btrfs", "zfs", "f2fs", "vfat", "exfat", "ntfs", "ntfs3", "fuseblk", "reiserfs", "jfs", "ubifs", "overlay", "bcachefs" };
    // a container has these as single files on the disk of its host: no disk of its own
    private static readonly HashSet<string> FileMounts = new(StringComparer.Ordinal) { "/etc/hosts", "/etc/hostname", "/etc/resolv.conf" };
    private static readonly string[] SkipMounts = ["/snap/", "/var/lib/docker/", "/var/lib/containers/", "/var/lib/kubelet/", "/run/", "/sys/", "/proc/", "/dev/"];

    public static MachineLoad Parse(string? output)
    {
        if (string.IsNullOrEmpty(output) || output.Length > 200_000) return MachineLoad.None;
        var stat = new List<string>(); var df = new List<string>(); var mem = new Dictionary<string, long>(StringComparer.Ordinal);
        int? cores = null; var part = "";
        foreach (var raw in output.Split('\n'))
        {
            var line = raw.TrimEnd('\r');
            if (line is "#stat" or "#cores" or "#mem" or "#df") { part = line; continue; }
            if (part == "#stat") stat.Add(line);
            else if (part == "#cores" && cores is null && int.TryParse(line.Trim(), NumberStyles.None, CultureInfo.InvariantCulture, out var n) && n is > 0 and < 10_000) cores = n;
            else if (part == "#mem" && line.Split(':', 2) is [var key, var rest] && Number(rest.Split(' ', StringSplitOptions.RemoveEmptyEntries).FirstOrDefault()) is { } kb) mem[key] = kb * 1024;
            else if (part == "#df") df.Add(line);
        }
        LoadSize? ram = null;
        if (mem.TryGetValue("MemTotal", out var total) && total > 0 && (mem.TryGetValue("MemAvailable", out var free) || mem.TryGetValue("MemFree", out free)))
        {
            var used = Math.Max(0, total - free);
            ram = new LoadSize("", used, total, MachineLoad.Percent(used, total));
        }
        return MachineLoad.Of(stat.Count >= 2 ? Cpu(stat[0], stat[1]) : null, cores, mean: false, ram, Disks(df));
    }

    /// <summary>What the processor did between two lines of <c>/proc/stat</c>: everything but idling and waiting for a disk.</summary>
    private static int? Cpu(string first, string second)
    {
        if (Times(first) is not { } a || Times(second) is not { } b) return null;
        var all = b.All - a.All;
        return all <= 0 || b.Idle < a.Idle ? null : MachineLoad.Percent(all - (b.Idle - a.Idle), all);
    }

    private static (long All, long Idle)? Times(string line)
    {
        var f = line.Split(' ', StringSplitOptions.RemoveEmptyEntries);
        if (f.Length < 5 || f[0] != "cpu") return null;
        // user nice system idle iowait irq softirq steal; the guests after them are in user already
        var n = f.Skip(1).Take(8).Select(Number).ToList();
        return n.Any(x => x is null) ? null : (n.Sum(x => x!.Value), n[3]!.Value + (n.Count > 4 ? n[4]!.Value : 0));
    }

    /// <summary>Device, type, 1024-blocks, used, available, percent, mount: real file systems only, a device mounted twice counts once (its shortest path).</summary>
    private static List<LoadSize> Disks(List<string> lines)
    {
        var best = new Dictionary<string, LoadSize>(StringComparer.Ordinal);
        foreach (var line in lines)
        {
            var f = line.Split(' ', 7, StringSplitOptions.RemoveEmptyEntries);
            if (f.Length < 7 || !RealFs.Contains(f[1]) || !f[6].StartsWith('/')) continue;
            var mount = f[6].TrimEnd();
            if (FileMounts.Contains(mount) || SkipMounts.Any(s => mount.StartsWith(s, StringComparison.Ordinal)) || (f[1] == "overlay" && mount != "/")) continue;
            if (Number(f[2]) is not { } total || Number(f[3]) is not { } used || Number(f[4]) is not { } free || total <= 0) continue;
            var key = f[0].StartsWith('/') ? f[0] : mount;
            if (best.TryGetValue(key, out var known) && known.Name.Length <= mount.Length) continue;
            best[key] = new LoadSize(MachineLoad.Clean(mount), used * 1024, total * 1024, MachineLoad.Percent(used, used + free));
        }
        return [.. best.Values];
    }

    private static long? Number(string? text) => long.TryParse(text, NumberStyles.None, CultureInfo.InvariantCulture, out var n) && n < long.MaxValue / 2048 ? n : null;
}

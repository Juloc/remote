using System.Buffers.Binary;

namespace Remote.Integrations.Display.Rdp;

/// <summary>One monitor of a session in the desktop's pixels; <see cref="Left"/> and <see cref="Top"/> place it relative to the primary one at (0, 0), so they can be negative.</summary>
public sealed record RdpMonitor(int Left, int Top, int Width, int Height, bool Primary);

/// <summary>The rule a list of monitors breaks (<see cref="MonitorLayout.Check"/>); <see cref="None"/> when it breaks none.</summary>
public enum MonitorRule
{
    None,

    /// <summary>Not 1 to 16 monitors, or more than the server takes.</summary>
    Count,

    /// <summary>A side under 200 or over 8192.</summary>
    Size,

    /// <summary>A width that is odd (MS-RDPEDISP 2.2.2.2.1).</summary>
    OddWidth,

    /// <summary>Not exactly one primary monitor.</summary>
    Primary,

    /// <summary>The primary monitor is not at (0, 0).</summary>
    PrimaryPlace,

    /// <summary>Two monitors cover the same pixels.</summary>
    Overlap,

    /// <summary>A monitor touches no other one that leads to the rest, neither along an edge nor at a corner.</summary>
    Detached,

    /// <summary>The rectangle around all monitors is larger than this client keeps a picture of.</summary>
    Desktop,

    /// <summary>All monitors together cover more pixels than the server takes.</summary>
    Area,
}

/// <summary>
/// The monitors of a session, checked: what a connect (the monitor data of MS-RDPBCGR 2.2.1.3.6) and a change during the session
/// (MS-RDPEDISP 2.2.2.2) take. Made by <see cref="Create"/> only.
/// </summary>
public sealed class MonitorLayout
{
    public const int MaxMonitors = 16;
    public const int MinSide = 200;
    public const int MaxSide = 8192;

    /// <summary>The longest side of the rectangle around all monitors (the same limit as for a desktop the server names).</summary>
    public const int MaxDesktopSide = 16384;

    private MonitorLayout(RdpMonitor[] monitors) => Monitors = monitors;

    public IReadOnlyList<RdpMonitor> Monitors { get; }

    /// <summary>The layout, or null and the rule that is broken.</summary>
    public static MonitorLayout? Create(IReadOnlyList<RdpMonitor> monitors, out MonitorRule broken)
    {
        var copy = monitors.Count <= MaxMonitors ? monitors.ToArray() : [];
        broken = Check(copy);
        return broken == MonitorRule.None ? new MonitorLayout(copy) : null;
    }

    /// <summary>The first rule the list breaks. <paramref name="maxMonitors"/> and <paramref name="maxArea"/> are what the server announced, where it did.</summary>
    public static MonitorRule Check(IReadOnlyList<RdpMonitor> monitors, int maxMonitors = MaxMonitors, long maxArea = long.MaxValue)
    {
        if (monitors.Count < 1 || monitors.Count > Math.Min(maxMonitors, MaxMonitors)) return MonitorRule.Count;
        if (monitors.Any(m => m.Width is < MinSide or > MaxSide || m.Height is < MinSide or > MaxSide)) return MonitorRule.Size;
        if (monitors.Any(m => (m.Width & 1) != 0)) return MonitorRule.OddWidth;
        if (monitors.Count(m => m.Primary) != 1) return MonitorRule.Primary;
        if (monitors.Any(m => m.Primary && (m.Left != 0 || m.Top != 0))) return MonitorRule.PrimaryPlace;

        // Far-out places first: what follows adds sides to them.
        if (monitors.Any(m => Math.Abs((long)m.Left) > MaxDesktopSide || Math.Abs((long)m.Top) > MaxDesktopSide)) return MonitorRule.Desktop;
        for (var i = 0; i < monitors.Count; i++)
        {
            for (var j = i + 1; j < monitors.Count; j++)
            {
                if (Overlap(monitors[i], monitors[j])) return MonitorRule.Overlap;
            }
        }

        var reached = new HashSet<int> { 0 };
        var next = new Stack<int>(reached);
        while (next.TryPop(out var from))
        {
            for (var i = 0; i < monitors.Count; i++)
            {
                if (!reached.Contains(i) && Touch(monitors[from], monitors[i]))
                {
                    reached.Add(i);
                    next.Push(i);
                }
            }
        }

        if (reached.Count != monitors.Count) return MonitorRule.Detached;
        var (_, _, width, height) = Bounds(monitors);
        if (width > MaxDesktopSide || height > MaxDesktopSide || (long)width * height > RdpClient.MaxPixels) return MonitorRule.Desktop;
        return monitors.Sum(m => (long)m.Width * m.Height) > maxArea ? MonitorRule.Area : MonitorRule.None;
    }

    /// <summary>The rectangle around all monitors: its top left corner (never right of or below the primary one) and its size, which is the size of the desktop.</summary>
    public static (int Left, int Top, int Width, int Height) Bounds(IReadOnlyList<RdpMonitor> monitors)
    {
        var left = monitors.Min(m => m.Left);
        var top = monitors.Min(m => m.Top);
        return (left, top, monitors.Max(m => m.Left + m.Width) - left, monitors.Max(m => m.Top + m.Height) - top);
    }

    private static bool Overlap(RdpMonitor a, RdpMonitor b) =>
        a.Left < b.Left + b.Width && b.Left < a.Left + a.Width && a.Top < b.Top + b.Height && b.Top < a.Top + a.Height;

    private static bool Touch(RdpMonitor a, RdpMonitor b) =>
        a.Left <= b.Left + b.Width && b.Left <= a.Left + a.Width && a.Top <= b.Top + b.Height && b.Top <= a.Top + a.Height;

    /// <summary>
    /// The monitors of the server's Monitor Layout PDU (MS-RDPBCGR 2.2.12.1): a count, then TS_MONITOR_DEF entries of 20 bytes (left, top,
    /// right, bottom inclusive, flags). Everything is the server's: null when the count is not 1 to 16, the entries are not all there or one of
    /// them has no size a monitor can have.
    /// </summary>
    internal static IReadOnlyList<RdpMonitor>? ReadServerLayout(ReadOnlySpan<byte> data)
    {
        if (data.Length < 4) return null;
        var count = BinaryPrimitives.ReadUInt32LittleEndian(data);
        if (count is 0 or > MaxMonitors || data.Length - 4 < (int)count * 20) return null;
        var monitors = new RdpMonitor[count];
        for (var i = 0; i < monitors.Length; i++)
        {
            var entry = data.Slice(4 + (i * 20), 20);
            var left = BinaryPrimitives.ReadInt32LittleEndian(entry);
            var top = BinaryPrimitives.ReadInt32LittleEndian(entry[4..]);
            var width = (long)BinaryPrimitives.ReadInt32LittleEndian(entry[8..]) - left + 1;
            var height = (long)BinaryPrimitives.ReadInt32LittleEndian(entry[12..]) - top + 1;
            if (width is < 1 or > MaxDesktopSide || height is < 1 or > MaxDesktopSide) return null;
            monitors[i] = new RdpMonitor(left, top, (int)width, (int)height, (BinaryPrimitives.ReadUInt32LittleEndian(entry[16..]) & 1) != 0);
        }

        return monitors;
    }
}

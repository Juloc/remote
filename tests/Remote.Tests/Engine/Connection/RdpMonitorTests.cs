using static Remote.Tests.Engine.ConnectionTests.RdpColorDepthTests;

namespace Remote.Tests.Engine.ConnectionTests;

/// <summary>
/// Several monitors: the rules of a layout, the bytes of the monitor data (MS-RDPBCGR 2.2.1.3.6 and 2.2.1.3.9) and of the Display Control
/// layout (MS-RDPEDISP 2.2.2.2), the server's Monitor Layout PDU (2.2.12.1) and what the stream does with a layout.
/// </summary>
public sealed class RdpMonitorTests
{
    // A primary monitor of 1920 x 1080 and one of 1280 x 1024 to its left.
    private static readonly RdpMonitor[] Two = [new(0, 0, 1920, 1080, true), new(-1280, 0, 1280, 1024, false)];

    // TS_MONITOR_DEF: left, top, right, bottom (inclusive), flags.
    private const string Definitions =
        "00 00 00 00 00 00 00 00 7F 07 00 00 37 04 00 00 01 00 00 00"
        + "00 FB FF FF 00 00 00 00 FF FF FF FF FF 03 00 00 00 00 00 00";

    private const string MonitorData = "05 C0 34 00 00 00 00 00 02 00 00 00" + Definitions;

    private static RdpOptions Options(IReadOnlyList<RdpMonitor> monitors) => new() { Host = "192.0.2.1", KeyboardLayout = 0x407, Monitors = monitors };

    private sealed class NoHandler : IRdpHandler
    {
        public void Updated(int x, int y, int width, int height) { }

        public void Resized(int width, int height) { }

        public void Cursor(int hotX, int hotY, int width, int height, ReadOnlySpan<byte> rgba) { }

        public void CursorHidden() { }

        public void CursorDefault() { }
    }

    [Fact]
    public async Task The_client_data_for_two_monitors_names_the_rectangle_around_them_and_each_one()
    {
        await using var client = new RdpClient(Options(Two), new NoHandler());

        // 3200 x 1080 in the core data, the monitor data after the network data; the monitor layout PDU flag (0x40) is in 0x6F
        Assert.Equal(Bytes(ClientData("80 0C 38 04", "18 00", "6F 00") + MonitorData), client.ClientData());
    }

    [Fact]
    public async Task A_server_that_takes_extended_client_data_gets_the_monitor_attributes_too()
    {
        await using var client = new RdpClient(Options(Two), new NoHandler()) { ServerFlags = 0x01 };

        // TS_UD_CS_MONITOR_EX: flags, attribute size 20, count; per monitor physical width and height 0, orientation 0, scale factors 100
        const string Attributes = "00 00 00 00 00 00 00 00 00 00 00 00 64 00 00 00 64 00 00 00";
        var extended = "08 C0 38 00 00 00 00 00 14 00 00 00 02 00 00 00" + Attributes + Attributes;
        Assert.Equal(Bytes(ClientData("80 0C 38 04", "18 00", "6F 00") + MonitorData + extended), client.ClientData());
    }

    [Fact]
    public async Task One_monitor_in_the_list_is_as_none()
    {
        await using var client = new RdpClient(new RdpOptions { Host = "192.0.2.1", Width = 1280, Height = 800, KeyboardLayout = 0x407, Monitors = [new(0, 0, 1920, 1080, true)] }, new NoHandler()) { ServerFlags = 0x01 };

        Assert.Equal(Bytes(ClientData("00 05 20 03", "18 00", "6F 00")), client.ClientData());
    }

    [Fact]
    public async Task A_layout_that_breaks_a_rule_ends_the_connect_before_anything_is_sent()
    {
        await using var client = new RdpClient(Options([new(0, 0, 1920, 1080, true), new(100, 0, 1920, 1080, false)]), new NoHandler());

        var failure = await Assert.ThrowsAsync<RdpException>(() => client.ConnectAsync(CancellationToken.None));

        Assert.Contains("Overlap", failure.Message);
    }

    // Each monitor as "left top width height primary", separated by ';'.
    private static RdpMonitor[] Parse(string text) =>
        [.. text.Split(';', StringSplitOptions.RemoveEmptyEntries).Select(one => one.Split(' ', StringSplitOptions.RemoveEmptyEntries).Select(int.Parse).ToArray()).Select(n => new RdpMonitor(n[0], n[1], n[2], n[3], n[4] == 1))];

    [Theory]
    [InlineData("0 0 1920 1080 1", MonitorRule.None)]
    [InlineData("0 0 1920 1080 1; 1920 0 1920 1080 0", MonitorRule.None)]
    [InlineData("0 0 1920 1080 1; -1280 56 1280 1024 0; 0 -1080 1920 1080 0", MonitorRule.None)]
    [InlineData("0 0 1920 1080 1; 1920 1080 800 600 0", MonitorRule.None)]                       // a shared corner
    [InlineData("0 0 200 200 1; 200 0 8192 200 0", MonitorRule.None)]
    [InlineData("", MonitorRule.Count)]
    [InlineData("0 0 198 1080 1", MonitorRule.Size)]
    [InlineData("0 0 1920 199 1", MonitorRule.Size)]
    [InlineData("0 0 8194 1080 1", MonitorRule.Size)]
    [InlineData("0 0 1921 1080 1", MonitorRule.OddWidth)]
    [InlineData("0 0 1920 1080 0", MonitorRule.Primary)]
    [InlineData("0 0 1920 1080 1; 1920 0 1920 1080 1", MonitorRule.Primary)]
    [InlineData("1920 0 1920 1080 1; 0 0 1920 1080 0", MonitorRule.PrimaryPlace)]
    [InlineData("0 0 1920 1080 1; 1918 0 1920 1080 0", MonitorRule.Overlap)]
    [InlineData("0 0 1920 1080 1; 0 0 800 600 0", MonitorRule.Overlap)]
    [InlineData("0 0 1920 1080 1; 1922 0 1920 1080 0", MonitorRule.Detached)]
    [InlineData("0 0 1920 1080 1; 1920 0 800 600 0; 5000 0 800 600 0", MonitorRule.Detached)]
    [InlineData("0 0 1920 1080 1; 2147483000 0 1920 1080 0", MonitorRule.Desktop)]
    [InlineData("0 0 1920 1080 1; -2147483648 0 1920 1080 0", MonitorRule.Desktop)]
    [InlineData("0 0 8192 200 1; 8192 0 8192 200 0; 16384 0 200 200 0", MonitorRule.Desktop)]    // wider than 16384
    [InlineData("0 0 8192 5000 1; 8192 0 800 600 0", MonitorRule.Desktop)]                       // more than one picture may have (PictureLimits)
    public void The_rules_of_a_layout(string monitors, MonitorRule broken)
    {
        var list = Parse(monitors);

        Assert.Equal(broken, MonitorLayout.Check(list));
        var layout = MonitorLayout.Create(list, out var said);
        Assert.Equal(broken, said);
        Assert.Equal(broken == MonitorRule.None, layout is not null);
    }

    [Fact]
    public void More_than_16_monitors_or_more_than_the_server_takes_are_refused()
    {
        var row = Enumerable.Range(0, 17).Select(i => new RdpMonitor(i * 200, 0, 200, 200, i == 0)).ToArray();

        Assert.Equal(MonitorRule.None, MonitorLayout.Check(row[..16]));
        Assert.Equal(MonitorRule.Count, MonitorLayout.Check(row));
        Assert.Null(MonitorLayout.Create(row, out var broken));
        Assert.Equal(MonitorRule.Count, broken);
        Assert.Equal(MonitorRule.Count, MonitorLayout.Check(Two, maxMonitors: 1));
        Assert.Equal(MonitorRule.Area, MonitorLayout.Check(Two, maxArea: (1920 * 1080) + (1280 * 1024) - 1));
        Assert.Equal(MonitorRule.None, MonitorLayout.Check(Two, maxArea: (1920 * 1080) + (1280 * 1024)));
    }

    // DISPLAYCONTROL_CAPS_PDU: 16 monitors (or as given), area factors 8192 and 8192.
    private static byte[] Capabilities(byte monitors = 16) => Bytes($"05 00 00 00 14 00 00 00 {monitors:X2} 00 00 00 00 20 00 00 00 20 00 00");

    private static (DisplayControlChannel Display, List<byte[]> Sent) Display()
    {
        var sent = new List<byte[]>();
        return (new DisplayControlChannel { Send = message => sent.Add(message.ToArray()) }, sent);
    }

    [Fact]
    public void The_display_control_layout_for_two_monitors()
    {
        var (display, sent) = Display();
        Assert.False(display.SetLayout(Two));          // the server has not said what it takes
        display.Receive(Capabilities());

        Assert.True(display.SetLayout(Two));

        // type 2, 96 bytes, entries of 40 bytes, two of them: flags, left, top, width, height, physical size, orientation, scale factors
        const string Rest = "00 00 00 00 00 00 00 00 00 00 00 00 64 00 00 00 64 00 00 00";
        Assert.Equal(
            Bytes("02 00 00 00 60 00 00 00 28 00 00 00 02 00 00 00"
                + "01 00 00 00 00 00 00 00 00 00 00 00 80 07 00 00 38 04 00 00" + Rest
                + "00 00 00 00 00 FB FF FF 00 00 00 00 00 05 00 00 00 04 00 00" + Rest),
            Assert.Single(sent));
    }

    [Fact]
    public void A_layout_the_server_does_not_take_is_not_sent()
    {
        var (display, sent) = Display();
        display.Receive(Capabilities(1));

        Assert.False(display.SetLayout(Two));
        Assert.Empty(sent);
    }

    [Fact]
    public void The_servers_monitor_layout_is_read_or_left_out()
    {
        var good = Bytes("02 00 00 00" + Definitions);

        Assert.Equal(Two, MonitorLayout.ReadServerLayout(good));
        Assert.Null(MonitorLayout.ReadServerLayout(good.AsSpan(0, good.Length - 1)));
        Assert.Null(MonitorLayout.ReadServerLayout(good.AsSpan(0, 3)));
        Assert.Null(MonitorLayout.ReadServerLayout(Bytes("00 00 00 00")));
        Assert.Null(MonitorLayout.ReadServerLayout(Bytes("FF FF FF FF" + Definitions)));
        Assert.Null(MonitorLayout.ReadServerLayout(Bytes("11 00 00 00" + Zeros(17 * 20))));
        // right is far left of left: no monitor
        Assert.Null(MonitorLayout.ReadServerLayout(Bytes("01 00 00 00 FF FF FF 7F 00 00 00 00 00 00 00 80 37 04 00 00 01 00 00 00")));
    }

    [Theory]
    [InlineData("02 00 00 00" + Definitions, 2)]
    [InlineData("FF FF FF FF", 0)]
    [InlineData("02", 0)]
    public async Task A_monitor_layout_from_the_server_never_fails_the_session(string content, int monitors)
    {
        using var server = new FakeRdpServer
        {
            Script = async tls =>
            {
                await tls.WriteAsync(FakeRdpServer.DemandActive());
                await tls.WriteAsync(FakeRdpServer.Data(0x37, Bytes(content)));
                await tls.WriteAsync(FakeRdpServer.Data(0x28));
            },
        };
        var options = new RdpOptions { Network = TestNetwork.Loose, Host = "127.0.0.1", Port = server.Port, UserName = "anna", Password = "throwaway-pw", CertificateWasKnown = () => true };
        await using var client = new RdpClient(options, new NoHandler());
        using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(30));

        await client.ConnectAsync(cts.Token);

        Assert.True(client.IsActive);
        Assert.Equal(monitors, client.ServerMonitors.Count);
    }

    [Fact]
    public async Task The_stream_sends_a_layout_and_stops_following_the_window_until_it_is_one_monitor_again()
    {
        await using var stream = new ScreenStream(new RdpOptions { Host = "rdp.invalid" });
        var two = MonitorLayout.Create(Two, out _)!;
        Assert.False(stream.SetMonitors(two));          // no Display Control yet
        var (display, sent) = Display();
        display.Receive(Capabilities());
        stream.AttachDisplay(display);

        Assert.True(stream.SetMonitors(two));
        Assert.True(stream.HasSeveralMonitors);
        Assert.True(stream.SetMonitors(MonitorLayout.Create([Two[0]], out _)!));

        Assert.False(stream.HasSeveralMonitors);
        Assert.Equal(2, sent.Count);
    }
}

using System.Buffers.Binary;

namespace Remote.Tests.Engine.ConnectionTests;

/// <summary>
/// Fewer colours (16 bits a pixel) towards the RDP server: what the client says while connecting (the client data of MS-RDPBCGR 2.2.1.3.2 and the
/// bitmap capability set of 2.2.7.1.2), and that what then comes at 16 bits ends in the right pixels.
/// </summary>
public sealed class RdpColorDepthTests
{
    private sealed class Handler : IRdpHandler
    {
        private readonly TaskCompletionSource _drawn = new(TaskCreationOptions.RunContinuationsAsynchronously);
        private int _updates;

        /// <summary>Done at the second rectangle: the test server sends a bitmap update and an orders update.</summary>
        public Task Drawn => _drawn.Task;

        public void Updated(int x, int y, int width, int height)
        {
            if (++_updates == 2) _drawn.TrySetResult();
        }

        public void Resized(int width, int height) { }

        public void Cursor(int hotX, int hotY, int width, int height, ReadOnlySpan<byte> rgba) { }

        public void CursorHidden() { }

        public void CursorDefault() { }
    }

    internal static byte[] Bytes(string hex) => Convert.FromHexString(string.Concat(hex.Where(c => !char.IsWhiteSpace(c))));

    internal static string Zeros(int count) => new('0', count * 2);

    // The client data of a 1280 x 800 session without channels: core data (216 bytes), cluster, security and network data.
    internal static string ClientData(string size, string highColorDepth, string earlyFlags, string coreLength = "D8 00") =>
        "01 C0" + coreLength + "04 00 08 00" + size + "01 CA 03 AA" + "07 04 00 00" + "61 4A 00 00"
        + "52 00 65 00 6D 00 6F 00 74 00 65 00" + Zeros(20)          // clientName "Remote", 32 bytes
        + "04 00 00 00 00 00 00 00 0C 00 00 00" + Zeros(64)          // keyboard type, subtype, function keys, imeFileName
        + "01 CA 01 00 00 00 00 00" + highColorDepth + "0F 00" + earlyFlags
        + Zeros(64) + "06 00" + "00 00 00 00"                        // clientDigProductId, connectionType, pad, serverSelectedProtocol
        + "04 C0 0C 00" + Zeros(8) + "02 C0 0C 00" + Zeros(8) + "03 C0 08 00 00 00 00 00";

    internal static RdpOptions Options(int depth = 32) => new() { Host = "192.0.2.1", Width = 1280, Height = 800, KeyboardLayout = 0x407, ColorDepth = depth };

    [Fact]
    public async Task The_client_data_for_full_colour_is_as_before()
    {
        await using var client = new RdpClient(Options(), new Handler());

        // highColorDepth 24, supportedColorDepths 24|16|15|32, earlyCapabilityFlags with RNS_UD_CS_WANT_32BPP_SESSION (0x0002)
        Assert.Equal(Bytes(ClientData("00 05 20 03", "18 00", "6F 00")), client.ClientData());
    }

    [Fact]
    public async Task The_client_data_for_16_bits_names_16_and_does_not_want_32()
    {
        await using var client = new RdpClient(Options(16), new Handler());

        Assert.Equal(Bytes(ClientData("00 05 20 03", "10 00", "6D 00")), client.ClientData());
    }

    [Fact]
    public async Task The_graphics_pipeline_is_only_announced_with_full_colour()
    {
        await using var full = new RdpClient(Options(), new Handler()) { AdvertiseGraphics = true };
        await using var few = new RdpClient(Options(16), new Handler()) { AdvertiseGraphics = true };

        Assert.Equal(Bytes(ClientData("00 05 20 03", "18 00", "6F 01")), full.ClientData());
        Assert.Equal(Bytes(ClientData("00 05 20 03", "10 00", "6D 00")), few.ClientData());
    }

    [Fact]
    public async Task The_confirm_active_names_16_bits_and_differs_in_nothing_else()
    {
        await using var client = new RdpClient(Options(16), new Handler());
        var few = client.ConfirmActiveBody(1280, 800, RdpClient.PreferredDepth(16, 16));
        var full = client.ConfirmActiveBody(1280, 800, RdpClient.PreferredDepth(32, 32));

        // TS_BITMAP_CAPABILITYSET: preferredBitsPerPixel 16, receive 1/4/8 bit, 1280 x 800, resize, compression, drawingFlags 0x08, multiple rectangles
        var set = Bytes("02 00 1C 00 10 00 01 00 01 00 01 00 00 05 20 03 00 00 01 00 01 00 00 08 01 00 00 00");
        var at = few.AsSpan().IndexOf(set);
        Assert.True(at > 0);
        Assert.Equal(few.Length, full.Length);
        Assert.Equal([at + 4], Enumerable.Range(0, few.Length).Where(i => few[i] != full[i]));
        Assert.Equal(32, full[at + 4]);
    }

    [Theory]
    [InlineData(32, 16, 32)]
    [InlineData(16, 16, 16)]
    [InlineData(16, 32, 32)]   // the server did not follow: what it says is what comes
    [InlineData(16, 0, 16)]
    public void The_bits_of_the_confirm_active(int asked, int server, int named) => Assert.Equal(named, RdpClient.PreferredDepth(asked, server));

    [Fact]
    public async Task A_bitmap_update_and_a_cached_bitmap_of_16_bits_end_in_the_right_pixels()
    {
        // four pixels of 5-6-5: red, green, blue, white
        const string Pixels = "00 F8 E0 07 1F 00 FF FF";

        // TS_UPDATE_BITMAP: one TS_BITMAP_DATA, 4 x 1 at (0,0), 16 bits, not compressed
        var bitmap = Bytes("01 00 01 00" + "00 00 00 00 03 00 00 00 04 00 01 00 10 00 00 00 08 00" + Pixels);

        // TS_UPDATE_ORDERS with two orders: Cache Bitmap revision 2 (cache 0, 16 bits, 4 x 1, 8 bytes, index 0), then a MemBlt of it to (2, 3)
        var orders = Bytes(
            "00 00 00 00 02 00 00 00"
            + "03 05 00 20 00 04" + "04 01 08 00" + Pixels
            + "09 0D FF 01" + "00 00 02 00 03 00 04 00 01 00 CC 00 00 00 00 00 00");
        using var server = new FakeRdpServer
        {
            Script = async tls =>
            {
                await tls.WriteAsync(FakeRdpServer.DemandActive(16, 16, 16));
                await tls.WriteAsync(FakeRdpServer.Data(0x28));
                await tls.WriteAsync(FakeRdpServer.Data(0x02, bitmap));
                await tls.WriteAsync(FakeRdpServer.Data(0x02, orders));
            },
        };
        var handler = new Handler();
        var options = new RdpOptions { Network = TestNetwork.Loose, Host = "127.0.0.1", Port = server.Port, UserName = "anna", Password = "throwaway-pw", CertificateWasKnown = () => true, ColorDepth = 16 };
        await using var client = new RdpClient(options, handler);
        using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(30));
        await client.ConnectAsync(cts.Token);
        var run = client.RunAsync(cts.Token);

        await handler.Drawn.WaitAsync(TimeSpan.FromSeconds(20), cts.Token);

        Assert.Equal(16, client.ColorDepth);
        uint[] wanted = [0xFFFF0000, 0xFF00FF00, 0xFF0000FF, 0xFFFFFFFF];
        lock (client.FrameLock)
        {
            for (var x = 0; x < wanted.Length; x++)
            {
                Assert.Equal(wanted[x], BinaryPrimitives.ReadUInt32LittleEndian(client.Framebuffer.AsSpan(x * 4)));
                Assert.Equal(wanted[x], BinaryPrimitives.ReadUInt32LittleEndian(client.Framebuffer.AsSpan(((3 * 16) + 2 + x) * 4)));
            }
        }

        await cts.CancelAsync();
        await run;
    }
}

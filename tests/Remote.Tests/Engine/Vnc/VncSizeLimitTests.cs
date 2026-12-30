using Microsoft.Extensions.Logging.Abstractions;
using Remote.Tests.Engine.ConnectionTests;
using Remote.Tests.Engine.StreamTests;
using static Remote.Tests.Engine.VncTests.FakeVncServer;

namespace Remote.Tests.Engine.VncTests;

/// <summary>What one picture and one rectangle may take: a length is checked against the announced size before memory is taken, and a desktop beyond the limit is refused.</summary>
public sealed class VncSizeLimitTests
{
    private sealed class Nothing : IRdpHandler
    {
        public void Updated(int x, int y, int width, int height) { }

        public void Resized(int width, int height) { }

        public void Cursor(int hotX, int hotY, int width, int height, ReadOnlySpan<byte> rgba) { }

        public void CursorHidden() { }

        public void CursorDefault() { }
    }

    private static VncOptions Options(FakeVncServer server) => new() { Network = TestNetwork.Loose, Host = "127.0.0.1", Port = server.Port, ConnectTimeout = TimeSpan.FromSeconds(5) };

    private static async Task<RdpException> RefusedAsync(FakeVncServer server, params byte[][] message)
    {
        await using var client = new VncClient(Options(server), new Nothing());
        using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(30));
        await client.ConnectAsync(cts.Token);
        var run = client.RunAsync(cts.Token);
        await server.Ready.WaitAsync(cts.Token);
        server.Send(message);
        return await Assert.ThrowsAsync<RdpException>(() => run.WaitAsync(TimeSpan.FromSeconds(10)));
    }

    [Theory]
    [InlineData(6)]       // zlib
    [InlineData(16)]      // ZRLE
    public async Task A_compressed_length_far_beyond_its_rectangle_ends_the_session_before_the_bytes_arrive(int encoding)
    {
        using var server = new FakeVncServer();

        var refused = await RefusedAsync(server, Update(Rect(0, 0, 1, 1, encoding, U32(32 * 1024 * 1024))));

        Assert.Contains("compressed rectangle", refused.Message);
    }

    [Fact]
    public async Task A_desktop_beyond_the_limit_is_refused_by_its_size()
    {
        using var server = new FakeVncServer { Width = 5000, Height = 4000 };
        await using var client = new VncClient(Options(server), new Nothing());

        var refused = await Assert.ThrowsAsync<RdpException>(() => client.ConnectAsync(CancellationToken.None));

        Assert.Contains("5000 x 4000", refused.Message);
        Assert.Empty(client.Framebuffer);
    }

    [Fact]
    public async Task A_desktop_that_grows_beyond_the_limit_ends_the_session()
    {
        using var server = new FakeVncServer();

        var refused = await RefusedAsync(server, Update(Rect(0, 0, 5000, 4000, -223)));

        Assert.Contains("5000 x 4000", refused.Message);
    }

    [Fact]
    public async Task Two_4K_screens_side_by_side_are_taken()
    {
        using var server = new FakeVncServer { Width = 7680, Height = 2160 };
        await using var client = new VncClient(Options(server), new Nothing());

        await client.ConnectAsync(CancellationToken.None);

        Assert.Equal((7680, 2160), (client.Width, client.Height));
    }

    [Fact]
    public async Task The_browser_hears_803_with_the_size()
    {
        Assert.SkipUnless(ScreenStream.IsAvailable, ScreenStream.UnavailableReason ?? "libopenh264 fehlt");
        using var server = new FakeVncServer { Width = 5000, Height = 4000 };
        using var relay = new ScreenRelay(NullLogger<ScreenRelay>.Instance);
        using var browser = new RelayBrowser();
        using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(20));

        var run = relay.RunAsync(browser.Server, ScreenTarget.ForVnc(Options(server), "u:c:s1"), _ => Task.FromResult(true), cts.Token, owner: Guid.NewGuid());
        var said = await browser.ErrorAsync(cts.Token);
        await run.WaitAsync(TimeSpan.FromSeconds(20));

        Assert.Equal((803, "5000 x 4000"), said);
    }

    [Fact]
    public async Task An_RDP_desktop_beyond_the_limit_is_refused_by_its_size()
    {
        using var server = new FakeRdpServer { Script = async tls => await tls.WriteAsync(FakeRdpServer.DemandActive(32, 5000, 4000)) };
        var options = new RdpOptions { Network = TestNetwork.Loose, Host = "127.0.0.1", Port = server.Port, UserName = "anna", Password = "throwaway-pw", CertificateWasKnown = () => true };
        await using var client = new RdpClient(options, new Nothing());
        using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(30));
        await client.ConnectAsync(cts.Token);

        var refused = await Assert.ThrowsAsync<RdpException>(() => client.RunAsync(cts.Token).WaitAsync(TimeSpan.FromSeconds(10)));

        Assert.Contains("5000 x 4000", refused.Message);
    }

    [Fact]
    public void Monitors_that_together_pass_the_limit_are_no_layout()
    {
        RdpMonitor[] three = [new(0, 0, 3840, 2160, true), new(3840, 0, 3840, 2160, false), new(7680, 0, 3840, 2160, false)];

        Assert.Equal(MonitorRule.Desktop, MonitorLayout.Check(three));
        Assert.Equal(MonitorRule.None, MonitorLayout.Check(three[..2]));
    }
}

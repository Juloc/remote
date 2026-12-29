using System.Collections.Concurrent;
using Remote.Integrations.Display;
using Remote.Integrations.Display.Rdp;
using Remote.Tests.Engine.ConnectionTests;

namespace Remote.Tests.Engine.StreamTests;

/// <summary>
/// A browser that comes back needs a key picture, and in the graphics pipeline only a new connection to the machine gives one. That connection starts with its pointer in the corner, and the page says where
/// the pointer is only when it moves: the first press after a reconnect went to the corner (the owner, 29 Dec). The stream carries the pointer over.
/// </summary>
public sealed class PointerAfterReconnectTests
{
    /// <summary>What one connection of the client sent after its desktop was live.</summary>
    private sealed class Heard
    {
        private readonly Lock _gate = new();
        private readonly List<byte> _bytes = [];
        public void Add(ReadOnlySpan<byte> bytes) { lock (_gate) _bytes.AddRange(bytes); }

        /// <summary>Whether a mouse event with these flags at this place arrived (TS_POINTER_EVENT: flags, x, y).</summary>
        public bool Has(int flags, int x, int y)
        {
            byte[] wanted = [(byte)flags, (byte)(flags >> 8), (byte)x, (byte)(x >> 8), (byte)y, (byte)(y >> 8)];
            lock (_gate) return _bytes.ToArray().AsSpan().IndexOf(wanted) >= 0;
        }
    }

    private const int Move = 0x0800, LeftDown = 0x9000, RightDown = 0xA000;

    private static async Task Until(Func<bool> done, string what)
    {
        for (var i = 0; i < 400 && !done(); i++) await Task.Delay(50);
        Assert.True(done(), what);
    }

    [Fact]
    public async Task The_first_press_after_the_machine_was_connected_again_lands_where_the_pointer_is()
    {
        var connections = new ConcurrentQueue<Heard>();
        using var server = new FakeRdpServer
        {
            Script = async tls =>
            {
                await tls.WriteAsync(FakeRdpServer.DemandActive(32, 800, 600));
                await tls.WriteAsync(FakeRdpServer.Data(0x28));
                var heard = new Heard();
                connections.Enqueue(heard);
                var buffer = new byte[4096];
                for (int n; (n = await tls.ReadAsync(buffer)) > 0;) heard.Add(buffer.AsSpan(0, n));
            },
        };
        var stream = new ScreenStream(new RdpOptions { Network = TestNetwork.Loose, Host = "127.0.0.1", Port = server.Port, UserName = "anna", Password = "throwaway-pw", CertificateWasKnown = () => true }, graphicsPipeline: true);
        using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(60));
        var run = stream.RunAsync(cts.Token);

        await Until(() => connections.Count == 1, "the first connection: " + server.Step);
        await Until(() => { stream.MouseMove(300, 200); return connections.First().Has(Move, 300, 200); }, "the first connection hears the pointer");

        stream.GfxFallbackRequested("test", remember: false, again: true);
        // while the machine is being connected again nobody is there to hear it: it waits and arrives in its order
        stream.MouseButton(2, true);
        stream.MouseButton(2, false);
        stream.MouseMove(310, 210);
        await Until(() => connections.Count == 2, "the second connection: " + server.Step);
        await Until(() => connections.Last().Has(Move, 310, 210), "the machine is told where the pointer stands");
        Assert.True(connections.Last().Has(RightDown, 300, 200), "a press of that moment is not lost, and lands where the pointer was then");
        stream.MouseButton(0, true);
        await Until(() => connections.Last().Has(LeftDown, 310, 210), "the press lands where the pointer is");
        Assert.False(connections.Last().Has(LeftDown, 0, 0));

        await cts.CancelAsync();
        try { await run; } catch (Exception e) when (e is OperationCanceledException or RdpException) { /* ended by the test */ }
    }

    [Fact]
    public async Task The_pointer_reaches_the_whole_desktop_after_the_graphics_pipeline_made_it_larger()
    {
        var connections = new ConcurrentQueue<Heard>();
        using var server = new FakeRdpServer
        {
            Script = async tls =>
            {
                await tls.WriteAsync(FakeRdpServer.DemandActive(32, 1536, 876));
                await tls.WriteAsync(FakeRdpServer.Data(0x28));
                var heard = new Heard();
                connections.Enqueue(heard);
                var buffer = new byte[4096];
                for (int n; (n = await tls.ReadAsync(buffer)) > 0;) heard.Add(buffer.AsSpan(0, n));
            },
        };
        var stream = new ScreenStream(new RdpOptions { Network = TestNetwork.Loose, Host = "127.0.0.1", Port = server.Port, UserName = "anna", Password = "throwaway-pw", CertificateWasKnown = () => true }, graphicsPipeline: true);
        using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(60));
        var run = stream.RunAsync(cts.Token);
        await Until(() => connections.Count == 1, "the connection: " + server.Step);

        // the pipeline says a larger desktop and nothing else does (no new activation): the lower and the right part were out of reach (the owner, 29 Dec)
        await Until(() => { stream.MouseMove(300, 200); return connections.First().Has(Move, 300, 200); }, "the connection hears the pointer");
        stream.MouseMove(2000, 1200);          // said a moment before the size is known, as after a reconnect
        stream.OnGfxSize(2560, 1320);
        stream.MouseButton(0, true);
        await Until(() => connections.First().Has(LeftDown, 2000, 1200), "a press in the lower half lands there");
        stream.MouseMove(2559, 1319);
        await Until(() => connections.First().Has(Move, 2559, 1319), "the pointer reaches the corner");
        stream.MouseMove(5000, 5000);
        stream.MouseButton(0, false);
        await Until(() => connections.First().Has(0x1000, 2559, 1319), "and never leaves the desktop");

        // the machine is connected again and says the same size as before: the new connection has to learn it too
        stream.MouseMove(1900, 1250);
        await Until(() => connections.First().Has(Move, 1900, 1250), "the pointer stands in the lower half");
        stream.GfxFallbackRequested("test", remember: false, again: true);
        await Until(() => connections.Count == 2, "the second connection: " + server.Step);
        stream.OnGfxSize(2560, 1320);
        stream.MouseButton(0, true);
        await Until(() => connections.Last().Has(LeftDown, 1900, 1250), "a press after the reconnect lands in the lower half");

        await cts.CancelAsync();
        try { await run; } catch (Exception e) when (e is OperationCanceledException or RdpException) { /* ended by the test */ }
    }
}

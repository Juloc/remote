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
}

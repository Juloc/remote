using System.Net;
using System.Net.Sockets;
using System.Net.WebSockets;
using Microsoft.Extensions.Logging.Abstractions;
using Remote.Integrations;
using Remote.Integrations.Ssh;

namespace Remote.Tests.Engine.Terminal;

/// <summary>A terminal session aimed at the server itself ends with its own code and text (decision 24), with the real SSH client behind the relay, and sends nothing to the target.</summary>
public sealed class OwnNetworkRelayTests
{
    [Fact]
    public async Task A_terminal_aimed_at_the_loopback_ends_with_code_521_and_the_text_and_touches_nothing()
    {
        var listener = new TcpListener(IPAddress.Loopback, 0);
        listener.Start();
        try
        {
            var port = ((IPEndPoint)listener.LocalEndpoint).Port;
            var (browser, server) = await SshRelayTests.SocketPairAsync();
            var target = new SshTarget(Guid.NewGuid(), new SshConnectOptions("127.0.0.1", port, "u", "p", 80, 24), null, null, (_, _) => Task.CompletedTask);
            var run = new SshRelay(NullLogger<SshRelay>.Instance).RunAsync(server, target, SshRelayTests.Alive, CancellationToken.None);

            var end = await SshRelayTests.ReceiveAsync(browser);
            Assert.Equal(SshProtocol.FromEnd, end[0]);
            var body = SshRelayTests.Body(end);
            Assert.Equal(SshProtocol.ErrorOwnNetwork, body.GetProperty("code").GetInt32());
            Assert.Equal(521, SshProtocol.ErrorOwnNetwork);
            Assert.Equal(RemoteOutbound.OwnNetworkText, body.GetProperty("message").GetString());
            await run.WaitAsync(TimeSpan.FromSeconds(30));
            Assert.False(listener.Pending());
        }
        finally { listener.Stop(); }
    }

    [Theory]
    [InlineData("rdp")]
    [InlineData("vnc")]
    public async Task A_picture_aimed_at_the_loopback_ends_with_code_521_and_touches_nothing(string kind)
    {
        Assert.SkipUnless(ScreenStream.IsAvailable, ScreenStream.UnavailableReason ?? "libopenh264 fehlt");
        var listener = new TcpListener(IPAddress.Loopback, 0);
        listener.Start();
        try
        {
            var port = ((IPEndPoint)listener.LocalEndpoint).Port;
            using var relay = new ScreenRelay(NullLogger<ScreenRelay>.Instance);
            var (browser, server) = await SshRelayTests.SocketPairAsync();
            var target = kind == "vnc"
                ? ScreenTarget.ForVnc(new Remote.Integrations.Display.Vnc.VncOptions { Host = "127.0.0.1", Port = port, Password = "secret12" }, "u:c:s1")
                : new ScreenTarget(new Remote.Integrations.Display.Rdp.RdpOptions { Host = "127.0.0.1", Port = port, UserName = "u", Password = "p" }, "u:c:s1");
            var run = relay.RunAsync(server, target, _ => Task.FromResult(true), CancellationToken.None, owner: Guid.NewGuid());

            using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(30));
            var buffer = new byte[4096];
            while (true)
            {
                var result = await browser.ReceiveAsync(buffer, cts.Token);
                Assert.NotEqual(WebSocketMessageType.Close, result.MessageType);
                if (buffer[0] != ScreenProtocol.ToBrowserError) continue;
                Assert.Equal(ScreenRelay.ErrorOwnNetwork, (buffer[1] << 8) | buffer[2]);
                Assert.Equal(521, ScreenRelay.ErrorOwnNetwork);
                Assert.Equal(RemoteOutbound.OwnNetworkText, System.Text.Encoding.UTF8.GetString(buffer, 3, result.Count - 3));
                break;
            }

            await run.WaitAsync(TimeSpan.FromSeconds(30));
            Assert.False(listener.Pending());
        }
        finally { listener.Stop(); }
    }
}

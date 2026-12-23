using System.Net;
using System.Net.Sockets;
using Remote.Integrations;

namespace Remote.Tests.Engine;

public class SilentLineTests
{
    [Fact]
    public async Task The_line_to_a_machine_is_asked_when_it_is_idle_and_gives_up()
    {
        using var listener = new TcpListener(IPAddress.Loopback, 0);
        listener.Start();
        using var socket = new Socket(SocketType.Stream, ProtocolType.Tcp);
        await socket.ConnectAsync((IPEndPoint)listener.LocalEndpoint, TestContext.Current.CancellationToken);
        await using var line = new NetworkStream(socket);
        SilentLine.Watch(line);
        Assert.Equal(1, (int)socket.GetSocketOption(SocketOptionLevel.Socket, SocketOptionName.KeepAlive)!);
        Assert.Equal(10, (int)socket.GetSocketOption(SocketOptionLevel.Tcp, SocketOptionName.TcpKeepAliveTime)!);
        Assert.Equal(3, (int)socket.GetSocketOption(SocketOptionLevel.Tcp, SocketOptionName.TcpKeepAliveRetryCount)!);
        SilentLine.Watch(new MemoryStream());          // anything else is left alone
    }
}

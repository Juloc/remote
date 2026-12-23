using System.Net.Sockets;

namespace Remote.Integrations;

/// <summary>
/// A machine that is switched off or loses its network says nothing: without this the last picture stood there for up to a quarter of an hour as if all were well. The operating system asks an idle line after 10 s and gives it up
/// after three asks without an answer (about 25 s); what was sent and is not confirmed gives up after 25 s too (Linux only, elsewhere the first part has to do).
/// </summary>
public static class SilentLine
{
    private const int Tcp = 6, UserTimeout = 18, GiveUpMs = 25_000;          // TCP_USER_TIMEOUT of Linux

    public static void Watch(Stream line)
    {
        if (line is not NetworkStream { Socket: var socket }) return;
        try
        {
            socket.SetSocketOption(SocketOptionLevel.Socket, SocketOptionName.KeepAlive, true);
            socket.SetSocketOption(SocketOptionLevel.Tcp, SocketOptionName.TcpKeepAliveTime, 10);
            socket.SetSocketOption(SocketOptionLevel.Tcp, SocketOptionName.TcpKeepAliveInterval, 5);
            socket.SetSocketOption(SocketOptionLevel.Tcp, SocketOptionName.TcpKeepAliveRetryCount, 3);
            if (OperatingSystem.IsLinux()) socket.SetRawSocketOption(Tcp, UserTimeout, BitConverter.GetBytes(GiveUpMs));
        }
        catch (SocketException) { /* a system without these options: the line works all the same */ }
    }
}

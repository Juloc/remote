using System.Text;
using Remote.Integrations.Display.Rdp;

namespace Remote.Tests.Engine.ConnectionTests;

/// <summary>
/// The connect sequence of the RDP client against a small server (docs/reviews/2026-12-13-rdp-connection.md): what is sent when the server
/// picks a weaker protocol than the one the client offered, the one time limit for the whole connect, and the order of the finishing messages.
/// </summary>
public sealed class RdpConnectTests
{
    private const string Password = "throwaway-pw";
    private const uint AutoLogon = 0x8;

    private sealed class NoHandler : IRdpHandler
    {
        public void Updated(int x, int y, int width, int height) { }

        public void Resized(int width, int height) { }

        public void Cursor(int hotX, int hotY, int width, int height, ReadOnlySpan<byte> rgba) { }

        public void CursorHidden() { }

        public void CursorDefault() { }
    }

    private static RdpOptions Options(FakeRdpServer server, string user = "anna", string password = Password, Func<bool>? known = null, TimeSpan? timeout = null) => new()
    {
        Host = "127.0.0.1",
        Port = server.Port,
        UserName = user,
        Password = password,
        ConnectTimeout = TimeSpan.FromSeconds(5),
        SignInTimeout = timeout ?? TimeSpan.FromSeconds(30),
        CertificateWasKnown = known,
    };

    // Writes the server's messages of a clean activation: Demand Active, then the Font Map.
    private static readonly Func<Stream, Task> Activation = async tls =>
    {
        await tls.WriteAsync(FakeRdpServer.DemandActive());
        await tls.WriteAsync(FakeRdpServer.Data(0x28));
    };

    private static (uint Flags, int PasswordBytes, bool PasswordInClear) LookAt(byte[] info)
    {
        var flags = BitConverter.ToUInt32(info, 8);
        var passwordBytes = BitConverter.ToUInt16(info, 16);
        return (flags, passwordBytes, info.AsSpan().IndexOf(Encoding.Unicode.GetBytes(Password)) >= 0);
    }

    [Fact]
    public async Task A_server_that_picks_plain_TLS_after_NLA_was_offered_gets_no_password_from_an_unknown_certificate()
    {
        using var server = new FakeRdpServer { Script = Activation };
        await using var client = new RdpClient(Options(server), new NoHandler());
        using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(30));
        await client.ConnectAsync(cts.Token);

        var (flags, passwordBytes, inClear) = LookAt(await server.ClientInfo);
        Assert.Equal(0u, flags & AutoLogon);
        Assert.Equal(0, passwordBytes);
        Assert.False(inClear);
    }

    [Fact]
    public async Task The_password_is_sent_over_plain_TLS_when_the_certificate_is_a_known_one()
    {
        using var server = new FakeRdpServer { Script = Activation };
        await using var client = new RdpClient(Options(server, known: () => true), new NoHandler());
        using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(30));
        await client.ConnectAsync(cts.Token);

        var (flags, passwordBytes, inClear) = LookAt(await server.ClientInfo);
        Assert.NotEqual(0u, flags & AutoLogon);
        Assert.Equal(Password.Length * 2, passwordBytes);
        Assert.True(inClear);
    }

    [Fact]
    public async Task A_connect_to_a_server_that_stays_silent_ends_at_the_deadline()
    {
        using var server = new FakeRdpServer { Silent = true };
        await using var client = new RdpClient(Options(server, timeout: TimeSpan.FromSeconds(1)), new NoHandler());
        using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(30));
        var started = DateTime.UtcNow;

        var failure = await Assert.ThrowsAsync<RdpException>(() => client.ConnectAsync(cts.Token));

        Assert.Contains("did not answer in time", failure.Message);
        Assert.True(DateTime.UtcNow - started < TimeSpan.FromSeconds(20));
        Assert.False(cts.IsCancellationRequested);
    }

    [Fact]
    public async Task A_Font_Map_before_any_Demand_Active_is_a_protocol_error()
    {
        using var server = new FakeRdpServer { Script = async tls => await tls.WriteAsync(FakeRdpServer.Data(0x28)) };
        await using var client = new RdpClient(Options(server, known: () => true), new NoHandler());
        using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(30));

        var failure = await Assert.ThrowsAsync<RdpException>(() => client.ConnectAsync(cts.Token));

        Assert.Contains("does not understand", failure.Message);
        Assert.False(client.IsActive);
        Assert.Equal(0, client.Width);
    }

    [Fact]
    public async Task A_Font_Map_after_the_Demand_Active_activates_the_session()
    {
        using var server = new FakeRdpServer { Script = Activation };
        await using var client = new RdpClient(Options(server, known: () => true), new NoHandler());
        using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(30));

        await client.ConnectAsync(cts.Token);

        Assert.True(client.IsActive);
        Assert.Equal(1280, client.Width);
    }
}

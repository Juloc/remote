using System.Text;
using Remote.Integrations.Display;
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
        Network = TestNetwork.Loose,
        Host = "127.0.0.1",
        Port = server.Port,
        UserName = user,
        Password = password,
        ConnectTimeout = TimeSpan.FromSeconds(30),
        SignInTimeout = timeout ?? TimeSpan.FromSeconds(30),
        CertificateWasKnown = known,
    };

    // Writes the server's messages of a clean activation: Demand Active, then the Font Map.
    private static readonly Func<Stream, Task> Activation = async tls =>
    {
        await tls.WriteAsync(FakeRdpServer.DemandActive());
        await tls.WriteAsync(FakeRdpServer.Data(0x28));
    };

    // A connect that ran into the time of the test says how far the server came.
    private static async Task Connect(RdpClient client, FakeRdpServer server, CancellationToken token)
    {
        try { await client.ConnectAsync(token); }
        catch (RdpException) when (token.IsCancellationRequested) { throw new TimeoutException("The connect hung; the server's step: " + server.Step); }
    }

    private static (uint Flags, int PasswordBytes, bool PasswordInClear) LookAt(byte[] info)
    {
        var flags = BitConverter.ToUInt32(info, 8);
        var passwordBytes = BitConverter.ToUInt16(info, 16);
        return (flags, passwordBytes, info.AsSpan().IndexOf(Encoding.Unicode.GetBytes(Password)) >= 0);
    }

    private static string ClientAddress(byte[] info)
    {
        var at = 22 + BitConverter.ToUInt16(info, 12) + 2 + BitConverter.ToUInt16(info, 14) + 2 + BitConverter.ToUInt16(info, 16) + 2 + 2 + 2;   // after the five strings and their terminators
        var length = BitConverter.ToUInt16(info, at + 2);
        return Encoding.Unicode.GetString(info, at + 4, length - 2);
    }

    [Fact]
    public async Task The_client_info_carries_the_real_local_address_of_the_connection()
    {
        using var server = new FakeRdpServer { Script = Activation };
        await using var client = new RdpClient(Options(server, known: () => true), new NoHandler());
        using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(30));
        await Connect(client, server, cts.Token);

        Assert.Equal("127.0.0.1", ClientAddress(await server.ClientInfo));
    }

    // The options the way the session planner makes them: the trust object decides, and says afterwards whether the certificate was known.
    private static RdpOptions Trusting(FakeRdpServer server, CertificateTrust trust, string password = Password) => new()
    {
        Network = TestNetwork.Loose,
        Host = "127.0.0.1",
        Port = server.Port,
        UserName = "anna",
        Password = password,
        ConnectTimeout = TimeSpan.FromSeconds(30),
        SignInTimeout = TimeSpan.FromSeconds(30),
        CertificateCheck = trust.Check,
        CertificateWasKnown = () => trust.WasKnown,
    };

    private static Task NothingSaved(string fingerprint, CancellationToken ct) => Task.CompletedTask;

    [Fact]
    public async Task A_server_that_picks_plain_TLS_after_NLA_was_offered_and_shows_an_unknown_certificate_gets_no_password_and_the_fingerprint_comes_back()
    {
        using var server = new FakeRdpServer { Script = Activation };
        var trust = new CertificateTrust(null, null, NothingSaved);
        using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(30));
        RdpException failure;
        await using (var client = new RdpClient(Trusting(server, trust), new NoHandler()))
        {
            failure = await Assert.ThrowsAsync<RdpException>(() => Connect(client, server, cts.Token));
        }

        Assert.Equal(server.Fingerprint, failure.CertificateToTrust);
        Assert.Null(failure.CertificateFingerprint);
        Assert.False(failure.IsLogonFailure);
        // The server never got to read a Client Info: nothing with the password went out.
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => server.ClientInfo.WaitAsync(TimeSpan.FromSeconds(10)));
    }

    [Fact]
    public async Task Without_a_certificate_check_the_certificate_counts_as_unknown_and_the_fingerprint_is_still_named()
    {
        using var server = new FakeRdpServer { Script = Activation };
        await using var client = new RdpClient(Options(server), new NoHandler());
        using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(30));

        var failure = await Assert.ThrowsAsync<RdpException>(() => Connect(client, server, cts.Token));

        Assert.Equal(server.Fingerprint, failure.CertificateToTrust);
    }

    [Fact]
    public async Task The_password_is_sent_over_plain_TLS_once_the_person_has_trusted_exactly_that_fingerprint()
    {
        using var server = new FakeRdpServer { Script = Activation };
        string? remembered = null;
        var trust = new CertificateTrust(null, server.Fingerprint, (fp, _) => { remembered = fp; return Task.CompletedTask; });
        await using var client = new RdpClient(Trusting(server, trust), new NoHandler());
        using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(30));
        await Connect(client, server, cts.Token);

        var (flags, passwordBytes, inClear) = LookAt(await server.ClientInfo);
        Assert.NotEqual(0u, flags & AutoLogon);
        Assert.Equal(Password.Length * 2, passwordBytes);
        Assert.True(inClear);
        // The certificate is remembered once the sign-in went through (the stream commits it; here the trust object itself).
        Assert.True(await trust.CommitAsync(cts.Token));
        Assert.Equal(server.Fingerprint, remembered);
    }

    [Fact]
    public async Task A_different_fingerprint_than_the_one_shown_does_not_open_the_way_for_the_password()
    {
        using var server = new FakeRdpServer { Script = Activation };
        var trust = new CertificateTrust(null, "SHA256:00:11", NothingSaved);
        await using var client = new RdpClient(Trusting(server, trust), new NoHandler());
        using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(30));

        var failure = await Assert.ThrowsAsync<RdpException>(() => Connect(client, server, cts.Token));

        Assert.Equal(server.Fingerprint, failure.CertificateToTrust);
    }

    [Fact]
    public async Task Without_credentials_a_plain_TLS_connect_with_an_unknown_certificate_goes_on_as_before()
    {
        using var server = new FakeRdpServer { Script = Activation };
        var trust = new CertificateTrust(null, null, NothingSaved);
        await using var client = new RdpClient(Trusting(server, trust, password: ""), new NoHandler());
        using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(30));

        await Connect(client, server, cts.Token);

        var (flags, passwordBytes, _) = LookAt(await server.ClientInfo);
        Assert.Equal(0u, flags & AutoLogon);
        Assert.Equal(0, passwordBytes);
    }

    [Fact]
    public async Task The_password_is_sent_over_plain_TLS_when_the_certificate_is_a_known_one()
    {
        using var server = new FakeRdpServer { Script = Activation };
        await using var client = new RdpClient(Options(server, known: () => true), new NoHandler());
        using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(30));
        await Connect(client, server, cts.Token);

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

        var failure = await Assert.ThrowsAsync<RdpException>(() => Connect(client, server, cts.Token));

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

        var failure = await Assert.ThrowsAsync<RdpException>(() => Connect(client, server, cts.Token));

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

        await Connect(client, server, cts.Token);

        Assert.True(client.IsActive);
        Assert.Equal(1280, client.Width);
    }
}

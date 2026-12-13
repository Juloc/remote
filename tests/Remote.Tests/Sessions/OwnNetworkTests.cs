using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using Base.Web.Net;
using Remote.Integrations;
using Remote.Integrations.Display.Rdp;
using Remote.Integrations.Display.Vnc;
using Remote.Integrations.Ssh;

namespace Remote.Tests.Sessions;

/// <summary>
/// Security (decision 24, SEC-09): no session of any kind reaches the server itself or its own networks, while a machine of the LAN stays reachable and an administrator can allow a named network. Every kind of session
/// is tried against the same addresses; a listener on this machine proves that a refused connection sends no byte (not even a connect).
/// </summary>
public sealed class OwnNetworkTests
{
    private sealed class NoHandler : IRdpHandler
    {
        public void Updated(int x, int y, int width, int height) { }
        public void Resized(int width, int height) { }
        public void Cursor(int hotX, int hotY, int width, int height, ReadOnlySpan<byte> rgba) { }
        public void CursorHidden() { }
        public void CursorDefault() { }
    }

    /// <summary>Tries every kind of session against a target; returns the code of the refusal, or null when the connection was not refused (it may fail later in the usual way).</summary>
    private static async Task<string?> RefusalAsync(string kind, string host, int port, OutboundRules rules)
    {
        using var limit = new CancellationTokenSource(TimeSpan.FromSeconds(20));
        try
        {
            switch (kind)
            {
                case "rdp":
                    await using (var rdp = new RdpClient(new RdpOptions { Host = host, Port = port, Network = rules, UserName = "u", Password = "p" }, new NoHandler()))
                        await rdp.ConnectAsync(limit.Token);
                    break;
                case "vnc":
                    await using (var vnc = new VncClient(new VncOptions { Host = host, Port = port, Network = rules, Password = "secret12" }, new NoHandler()))
                        await vnc.ConnectAsync(limit.Token);
                    break;
                default:
                    await using (var ssh = new SshNetSession())
                        await ssh.ConnectAsync(new SshConnectOptions(host, port, "u", "p", 80, 24) { Network = rules, ConnectTimeout = TimeSpan.FromSeconds(3) }, _ => true, limit.Token);
                    break;
            }
        }
        catch (RdpException e) { return e.Refusal; }
        catch (SshException e) { return e.Failure switch { SshFailure.OwnNetwork => "outbound.own_network", SshFailure.NotAllowed => "outbound.private", _ => null }; }
        catch (Exception e) when (e is IOException or SocketException or OperationCanceledException) { return null; }
        return null;
    }

    public static TheoryData<string, string> Loopbacks()
    {
        var data = new TheoryData<string, string>();
        foreach (var kind in new[] { "rdp", "vnc", "ssh" })
            foreach (var host in new[] { "127.0.0.1", "127.0.0.7", "::1", "[::1]", "localhost", "::ffff:127.0.0.1" })
                data.Add(kind, host);
        return data;
    }

    [Theory]
    [MemberData(nameof(Loopbacks))]
    public async Task Loopback_is_refused_before_any_byte_for_every_kind_of_session(string kind, string host)
    {
        var listener = new TcpListener(IPAddress.Loopback, 0);
        listener.Start();
        try
        {
            var port = ((IPEndPoint)listener.LocalEndpoint).Port;
            Assert.Equal("outbound.own_network", await RefusalAsync(kind, host, port, RemoteOutbound.Strict));
            await Task.Delay(100);
            Assert.False(listener.Pending(), "the listener saw a connection from a refused session");
        }
        finally { listener.Stop(); }
    }

    [Theory]
    [InlineData("rdp")]
    [InlineData("vnc")]
    [InlineData("ssh")]
    public async Task An_exception_for_the_loopback_is_not_taken(string kind)
    {
        var listener = new TcpListener(IPAddress.Loopback, 0);
        listener.Start();
        try
        {
            // the base refuses to parse a range that holds the loopback; even rules built by hand with one never lift it
            var rules = RemoteOutbound.Rules([new IPNetwork(IPAddress.Parse("127.0.0.0"), 8)]);
            Assert.Equal("outbound.own_network", await RefusalAsync(kind, "127.0.0.1", ((IPEndPoint)listener.LocalEndpoint).Port, rules));
            Assert.False(listener.Pending());
        }
        finally { listener.Stop(); }
    }

    /// <summary>This machine's first IPv4 interface address with its prefix, and an address of the same network that is neither the machine itself nor a gateway; null on a machine with no such network.</summary>
    private static (IPAddress Own, IPAddress Neighbour, IPNetwork Network)? OwnNetwork()
    {
        foreach (var nic in NetworkInterface.GetAllNetworkInterfaces())
        {
            if (nic.OperationalStatus != OperationalStatus.Up || nic.NetworkInterfaceType == NetworkInterfaceType.Loopback) continue;
            var props = nic.GetIPProperties();
            foreach (var u in props.UnicastAddresses)
            {
                if (u.Address.AddressFamily != AddressFamily.InterNetwork || u.PrefixLength is < 8 or > 24 || IPAddress.IsLoopback(u.Address)) continue;
                var bytes = u.Address.GetAddressBytes();
                for (byte last = 200; last < 250; last++)
                {
                    var candidate = new IPAddress([bytes[0], bytes[1], bytes[2], last]);
                    if (candidate.Equals(u.Address) || props.GatewayAddresses.Any(g => g.Address.Equals(candidate))) continue;
                    var network = new IPNetwork(new IPAddress([bytes[0], bytes[1], bytes[2], 0]), 24);
                    return (u.Address, candidate, network);
                }
            }
        }

        return null;
    }

    [Theory]
    [InlineData("rdp")]
    [InlineData("vnc")]
    [InlineData("ssh")]
    public async Task An_address_of_the_server_itself_is_refused_and_no_exception_lifts_it(string kind)
    {
        var own = OwnNetwork();
        Assert.SkipWhen(own is null, "this machine has no IPv4 network besides the loopback");
        var (address, _, network) = own.Value;
        Assert.Equal("outbound.own_network", await RefusalAsync(kind, address.ToString(), 3389, RemoteOutbound.Strict));
        Assert.Equal("outbound.own_network", await RefusalAsync(kind, address.ToString(), 3389, RemoteOutbound.Rules([network])));
    }

    [Theory]
    [InlineData("rdp")]
    [InlineData("vnc")]
    [InlineData("ssh")]
    public async Task An_address_in_an_own_network_is_refused_and_the_same_address_in_the_exceptions_is_allowed(string kind)
    {
        var own = OwnNetwork();
        Assert.SkipWhen(own is null, "this machine has no IPv4 network besides the loopback");
        var (_, neighbour, network) = own.Value;
        Assert.Equal("outbound.own_network", await RefusalAsync(kind, neighbour.ToString(), 3389, RemoteOutbound.Strict));
        // allowed: the connection is attempted and fails the usual way (nobody answers there), it is not refused
        Assert.Null(await RefusalAsync(kind, neighbour.ToString(), 3389, RemoteOutbound.Rules([network])));
        Assert.Null(await RefusalAsync(kind, neighbour.ToString(), 3389, RemoteOutbound.Rules([new IPNetwork(neighbour, 32)])));
    }

    [Fact]
    public async Task A_lan_style_address_outside_the_own_networks_is_allowed_and_the_never_addresses_are_not()
    {
        var own = OwnNetwork();
        Assert.SkipWhen(own is not null && own.Value.Network.Contains(IPAddress.Parse("192.0.2.55")), "this machine sits in the test range");
        Assert.Equal(IPAddress.Parse("192.0.2.55"), await RemoteOutbound.ResolveAsync("192.0.2.55", 3389, RemoteOutbound.Strict, default));
        Assert.Equal(IPAddress.Parse("2001:db8::7"), await RemoteOutbound.ResolveAsync("2001:db8::7", 22, RemoteOutbound.Strict, default));
        foreach (var never in new[] { "169.254.169.254", "0.0.0.0", "224.0.0.1" })
            Assert.Equal("outbound.private", (await Assert.ThrowsAsync<OutboundRefusedException>(() => RemoteOutbound.ResolveAsync(never, 22, RemoteOutbound.Strict, default))).Code);
    }

    [Fact]
    public async Task A_name_that_resolves_to_loopback_is_refused_and_a_name_that_resolves_to_nothing_is_not_a_guard_refusal()
    {
        Assert.Equal("outbound.own_network", (await Assert.ThrowsAsync<OutboundRefusedException>(() => RemoteOutbound.ResolveAsync("localhost", 22, RemoteOutbound.Strict, default))).Code);
        var unresolved = await Assert.ThrowsAnyAsync<Exception>(() => RemoteOutbound.ResolveAsync("no-such-host.invalid", 22, RemoteOutbound.Strict, default));
        Assert.True(unresolved is SocketException || unresolved is OutboundRefusedException { Code: "outbound.unresolved" });
    }

    [Fact]
    public async Task Ssh_goes_on_to_the_next_address_of_a_name_when_the_first_does_not_answer()
    {
        // a dual-stack name: the first address (IPv6 loopback) has no listener, the second (IPv4 loopback) has; both pass the guard
        var listener = new TcpListener(IPAddress.Loopback, 0);
        listener.Start();
        try
        {
            var port = ((IPEndPoint)listener.LocalEndpoint).Port;
            RemoteOutbound.TestResolve.Value = _ => [IPAddress.IPv6Loopback, IPAddress.Loopback];
            var accepted = listener.AcceptTcpClientAsync();
            await using var ssh = new SshNetSession();
            var connect = ssh.ConnectAsync(new SshConnectOptions("dual.test", port, "u", "p", 80, 24) { Network = TestNetwork.Loose, ConnectTimeout = TimeSpan.FromSeconds(3) }, _ => true, CancellationToken.None);
            using var client = await accepted.WaitAsync(TimeSpan.FromSeconds(10));   // the second address was tried
            await Assert.ThrowsAsync<SshException>(() => connect);                     // the silent fake is no SSH server: the end is a timeout, not an unreachable target
        }
        finally { RemoteOutbound.TestResolve.Value = null; listener.Stop(); }
    }

    [Fact]
    public void The_rules_are_the_lan_rules_with_the_own_networks_blocked()
    {
        var rules = RemoteOutbound.Rules(Outbound.ParseNetworks("192.0.2.0/24").Value);
        Assert.True(rules.AllowPrivate && rules.AllowLiterals && rules.AllowLocalNames && rules.BlockOwn);
        Assert.Null(rules.Ports);
        Assert.Single(rules.OwnExceptions!);
        Assert.True(RemoteOutbound.Strict.BlockOwn);
        Assert.Empty(RemoteOutbound.Strict.OwnExceptions ?? []);
    }
}

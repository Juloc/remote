using System.Net;
using System.Net.NetworkInformation;
using System.Text.RegularExpressions;
using Base.Core;
using Base.Web.Net;
using Remote.Integrations;

namespace Remote.Sessions;

/// <summary>
/// What an administrator allowed although it lies in the server's own networks (decision 24): networks by number and machines by NAME. A container gets another number at every restart, so an exception by number is good
/// only until then (23 Dec 2026: after a restart of the server Remote refused every connection to the owner's own machine); a name is looked up anew for each connection and allows exactly the addresses it leads to now.
/// Whatever is allowed here, the server itself stays closed: the base refuses loopback and the server's own addresses, and a gateway of one of its networks (the server seen from inside) or the app's database is no
/// target either.
/// </summary>
public sealed partial record OwnTargets(IReadOnlyList<IPNetwork> Networks, IReadOnlySet<string> Names)
{
    public static OwnTargets None { get; } = new([], new HashSet<string>());

    [GeneratedRegex(@"^(?=.{1,100}$)(?=.*[A-Za-z])[A-Za-z0-9](?:[A-Za-z0-9_-]{0,62})(?:\.[A-Za-z0-9](?:[A-Za-z0-9_-]{0,62}))*$")]
    private static partial Regex NameForm();

    /// <summary>The name as it is compared: without the dot at the end, in small letters.</summary>
    public static string Clean(string host) => host.Trim().TrimEnd('.').ToLowerInvariant();

    /// <summary>A name of a machine; never one that means the server itself, whatever it leads to.</summary>
    public static bool IsName(string entry)
    {
        var name = Clean(entry);
        return NameForm().IsMatch(name) && !IPAddress.TryParse(name, out _) && name != "localhost" && !name.EndsWith(".localhost", StringComparison.Ordinal) && !name.EndsWith("docker.internal", StringComparison.Ordinal);
    }

    /// <summary>Reads the lines of the setting. An error of the base's parser names the entries that are neither a network nor a name.</summary>
    public static Result<OwnTargets> Parse(IEnumerable<string> lines)
    {
        var entries = lines.SelectMany(line => line.Split([',', ' ', '\n', '\r', '\t'], StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)).ToList();
        var names = entries.Where(IsName).Select(Clean).ToHashSet(StringComparer.Ordinal);
        if (names.Count > SessionSettingRules.MostOwnTargets) return Error.Invalid("outbound.networks", "Too many names.");
        var networks = Outbound.ParseNetworks(string.Join('\n', entries.Where(e => !IsName(e))));
        return networks.Ok ? new OwnTargets(networks.Value, names) : networks.Error!;
    }

    /// <summary>The rules for one target: when its name is allowed, the addresses it leads to now are too, one by one. A target that leads to a closed address gets no exception at all, also when an allowed network holds it.</summary>
    /// <param name="listed">The machine comes from the JulOS list: those are the owner's own computers and always allowed (his decision, 23 Dec 2026), whatever address they have now.</param>
    /// <param name="closed">Addresses that stay closed: the gateways of the own networks and the app's database.</param>
    public async Task<OutboundRules> RulesForAsync(string host, IOutboundPolicy policy, Func<string, CancellationToken, Task<IPAddress[]>> resolve, IReadOnlySet<IPAddress> closed, CancellationToken ct, bool listed = false)
    {
        if (!listed && Names.Count == 0 && Networks.Count == 0) return policy.Rules([]);
        var found = await AddressesAsync(host, resolve, ct);
        if (found.Any(closed.Contains)) return policy.Rules([]);
        return policy.Rules(listed || Names.Contains(Clean(host)) ? [.. Networks, .. found.Select(a => new IPNetwork(a, a.GetAddressBytes().Length * 8))] : Networks);
    }

    /// <summary>What a host leads to now, in plain form; nothing when it leads nowhere (the connection then says so).</summary>
    public static async Task<IPAddress[]> AddressesAsync(string host, Func<string, CancellationToken, Task<IPAddress[]>> resolve, CancellationToken ct)
    {
        var name = Clean(host).Trim('[', ']');
        try { return [.. (IPAddress.TryParse(name, out var literal) ? [literal] : await resolve(name, ct)).Select(a => a.IsIPv4MappedToIPv6 ? a.MapToIPv4() : a)]; }
        catch (Exception e) when (e is System.Net.Sockets.SocketException or ArgumentException) { return []; }
    }

    /// <summary>The gateways of a container's networks: that is the server it runs on. Outside a container a gateway is the router, a machine like others.</summary>
    public static IEnumerable<IPAddress> Gateways()
    {
        if (Environment.GetEnvironmentVariable("DOTNET_RUNNING_IN_CONTAINER") != "true") return [];
        NetworkInterface[] all;
        try { all = NetworkInterface.GetAllNetworkInterfaces(); } catch (NetworkInformationException) { return []; }
        var list = new List<IPAddress>();
        foreach (var nic in all)
        {
            if (nic.NetworkInterfaceType == NetworkInterfaceType.Loopback) continue;
            foreach (var g in nic.GetIPProperties().GatewayAddresses) list.Add(g.Address);
            // a second Docker network has no default route, but its first address is the server all the same
            foreach (var a in nic.GetIPProperties().UnicastAddresses)
                if (a.Address.AddressFamily == System.Net.Sockets.AddressFamily.InterNetwork && a.PrefixLength is > 0 and < 31) list.Add(FirstOf(a.Address, a.PrefixLength));
        }

        return list;
    }

    /// <summary>The first usable address of the network of <paramref name="address"/>.</summary>
    internal static IPAddress FirstOf(IPAddress address, int prefix)
    {
        var bytes = address.GetAddressBytes();
        var number = (uint)(bytes[0] << 24 | bytes[1] << 16 | bytes[2] << 8 | bytes[3]) & (uint.MaxValue << (32 - prefix));
        number++;
        return new IPAddress([(byte)(number >> 24), (byte)(number >> 16), (byte)(number >> 8), (byte)number]);
    }
}

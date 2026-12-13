using System.Net;
using Base.Web.Net;

namespace Remote.Integrations;

/// <summary>
/// The one place that builds the rules of every connection from this server to a target that a person names (SEC-09, decision 24): a machine of the LAN by name or by number, on any port, but never the server itself
/// or a network of its own interfaces (its database, the Docker and proxy networks), unless an administrator allowed the network by name. The guard is the base's <see cref="Outbound"/>; nothing of it is copied here.
/// </summary>
public static class RemoteOutbound
{
    /// <summary>The rules: private networks, numbers and local names allowed (LAN machines), any port, the own networks refused except <paramref name="exceptions"/>.</summary>
    public static OutboundRules Rules(IReadOnlyList<IPNetwork>? exceptions = null) =>
        new(AllowPrivate: true, Ports: null, AllowLiterals: true, AllowLocalNames: true, SkipRefused: false, BlockOwn: true, OwnExceptions: exceptions);

    /// <summary>What a refused session tells the person; the server writes German, the browser maps the text to the language of the person (<c>err.ownNetwork</c>, <c>err.addressNotAllowed</c>).</summary>
    public const string OwnNetworkText = "Diese Adresse gehört zum Server selbst oder zu seinen eigenen Netzen. Ein Administrator kann sie in den Einstellungen erlauben.",
        NotAllowedText = "Diese Adresse ist für Verbindungen nicht erlaubt.";

    /// <summary>The rules with no exception: what a connection gets when nobody gave it others.</summary>
    public static OutboundRules Strict { get; } = Rules();

    /// <summary>
    /// For a client that cannot take a socket (SSH.NET): the address to connect to. The form of the host is checked, a name is looked up, and every address is judged with <see cref="Outbound.IsAllowed"/>; when one is refused the
    /// whole name is refused (the same as the base's connection). Throws <see cref="OutboundRefusedException"/>; the caller connects to the returned address as a number, so the name is never looked up a second time.
    /// </summary>
    public static async Task<IPAddress> ResolveAsync(string host, int port, OutboundRules rules, CancellationToken ct) => (await ResolveAllAsync(host, port, rules, ct).ConfigureAwait(false))[0];

    /// <summary>Only for tests: names resolved by the test instead of DNS, for the calls of this async flow.</summary>
    internal static readonly AsyncLocal<Func<string, IPAddress[]>?> TestResolve = new();

    /// <summary>Like <see cref="ResolveAsync"/>, but every address of the name, all of them checked, in the order the resolver gave them: the caller tries them in turn (a dual-stack name whose first address does not answer).</summary>
    public static async Task<IPAddress[]> ResolveAllAsync(string host, int port, OutboundRules rules, CancellationToken ct)
    {
        var form = Outbound.CheckHost(host, port, rules);
        if (!form.Ok) throw new OutboundRefusedException(form.Error!.Code, form.Error.Message);
        var name = host.Trim().Trim('[', ']').TrimEnd('.');
        var resolved = IPAddress.TryParse(name, out var literal) ? [literal] : TestResolve.Value is { } test ? test(name) : await Dns.GetHostAddressesAsync(name, ct).ConfigureAwait(false);
        if (resolved.Length == 0) throw new OutboundRefusedException("outbound.unresolved", "The name does not lead anywhere.");
        var refused = resolved.FirstOrDefault(a => !Outbound.IsAllowed(a, rules));
        if (refused is not null)
        {
            // own network when the same rules without BlockOwn would let the address through, else it is not allowed at all (link-local, multicast, "any")
            var own = Outbound.IsAllowed(refused, rules with { BlockOwn = false, OwnExceptions = null });
            throw own ? new OutboundRefusedException("outbound.own_network", "The address belongs to the server itself or to its own networks.") : new OutboundRefusedException("outbound.private", "The address is not allowed.");
        }

        return resolved;
    }
}

/// <summary>What the app's connections may reach, made from the exceptions of the setting. An interface so the dev host (never the image) can swap the rules for its throwaway targets on 127.0.0.1.</summary>
public interface IOutboundPolicy
{
    OutboundRules Rules(IReadOnlyList<IPNetwork> exceptions);
}

/// <summary>The app's policy: <see cref="RemoteOutbound.Rules"/>.</summary>
public sealed class RemoteOutboundPolicy : IOutboundPolicy
{
    public OutboundRules Rules(IReadOnlyList<IPNetwork> exceptions) => RemoteOutbound.Rules(exceptions);
}

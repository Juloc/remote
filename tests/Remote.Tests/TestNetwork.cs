using Base.Web.Net;

namespace Remote.Tests;

/// <summary>
/// The rules of a test that connects to its own machine (a fake server on 127.0.0.1, a throwaway container next to the test): the app's rules (<see cref="Remote.Integrations.RemoteOutbound"/>) refuse exactly that
/// (decision 24), so such a test says on purpose that it needs a looser guard. Never used by a test of the guard itself, and never by the app.
/// </summary>
public static class TestNetwork
{
    public static readonly OutboundRules Loose = new(AllowPrivate: true, AllowLiterals: true, AllowLocalNames: true);
}

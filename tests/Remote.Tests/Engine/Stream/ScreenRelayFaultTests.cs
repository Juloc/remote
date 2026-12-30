using Microsoft.Extensions.Logging;
using Remote.Integrations.Display.Vnc;
using Remote.Tests.Engine.VncTests;

namespace Remote.Tests.Engine.StreamTests;

/// <summary>An error nobody expected ends the session, gives its place back and is written to the log once.</summary>
public sealed class ScreenRelayFaultTests
{
    private sealed class Lines : ILogger<ScreenRelay>
    {
        private readonly List<(LogLevel Level, Exception? Error)> _lines = [];

        public IDisposable? BeginScope<TState>(TState state) where TState : notnull => null;

        public bool IsEnabled(LogLevel logLevel) => true;

        public void Log<TState>(LogLevel logLevel, EventId eventId, TState state, Exception? exception, Func<TState, Exception?, string> formatter)
        {
            lock (_lines) _lines.Add((logLevel, exception));
        }

        public int Errors { get { lock (_lines) return _lines.Count(l => l.Level >= LogLevel.Warning && l.Error is NotSupportedException); } }
    }

    private static VncOptions Options(FakeVncServer server, Func<string, bool>? check = null) =>
        new() { Network = TestNetwork.Loose, Host = "127.0.0.1", Port = server.Port, CertificateCheck = check, ConnectTimeout = TimeSpan.FromSeconds(5) };

    // the only place of a relay with one is free: a new session is opened, not turned away as busy
    private static async Task AssertPlaceIsFreeAsync(ScreenRelay relay, CancellationToken ct)
    {
        using var server = new FakeVncServer();
        using var browser = new RelayBrowser();
        var run = relay.RunAsync(browser.Server, ScreenTarget.ForVnc(Options(server), "u:c:s2"), _ => Task.FromResult(true), ct, owner: Guid.NewGuid());
        var first = await browser.ReadAsync(ct);
        Assert.NotNull(first);
        Assert.NotEqual(ScreenProtocol.ToBrowserError, first[0]);
        await browser.Client.CloseOutputAsync(System.Net.WebSockets.WebSocketCloseStatus.NormalClosure, null, ct);
        while (await browser.ReadAsync(ct) is not null)
        {
        }

        await run.WaitAsync(TimeSpan.FromSeconds(20), ct);
    }

    [Fact]
    public async Task An_unexpected_error_of_the_session_ends_it_frees_its_place_and_is_logged_once()
    {
        Assert.SkipUnless(ScreenStream.IsAvailable, ScreenStream.UnavailableReason ?? "libopenh264 fehlt");
        using var certificate = FakeVncServer.NewCertificate();
        using var server = new FakeVncServer { Types = [19], SubTypes = [260], Certificate = certificate };
        var trust = new CertificateTrust(null, null, (_, _) => throw new NotSupportedException("made up"));
        var log = new Lines();
        using var relay = new ScreenRelay(log, maxSessions: 1);
        using var browser = new RelayBrowser();
        using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(30));

        var run = relay.RunAsync(browser.Server, ScreenTarget.ForVnc(Options(server, trust.Check), "u:c:s1", trust: trust), _ => Task.FromResult(true), cts.Token, owner: Guid.NewGuid());
        var said = await browser.ErrorAsync(cts.Token);
        await run.WaitAsync(TimeSpan.FromSeconds(20), cts.Token);

        Assert.Equal(ScreenRelay.ErrorConnectFailed, said.Code);
        Assert.Equal(1, log.Errors);
        await AssertPlaceIsFreeAsync(relay, cts.Token);
    }

    [Fact]
    public async Task An_unexpected_error_beside_the_session_ends_it_too()
    {
        Assert.SkipUnless(ScreenStream.IsAvailable, ScreenStream.UnavailableReason ?? "libopenh264 fehlt");
        using var server = new FakeVncServer();
        var log = new Lines();
        using var relay = new ScreenRelay(log, maxSessions: 1, keep: TimeSpan.FromMinutes(1));
        using var browser = new RelayBrowser();
        using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(30));

        var run = relay.RunAsync(browser.Server, ScreenTarget.ForVnc(Options(server), "u:c:s1"), _ => throw new NotSupportedException("made up"), cts.Token, sessionCheck: TimeSpan.FromMilliseconds(200), owner: Guid.NewGuid());
        await browser.ErrorAsync(cts.Token);
        await run.WaitAsync(TimeSpan.FromSeconds(20), cts.Token);

        Assert.Equal(0, relay.DetachedCount);
        Assert.Equal(1, log.Errors);
        await AssertPlaceIsFreeAsync(relay, cts.Token);
    }

    [Fact]
    public async Task A_kept_session_that_ended_with_an_unexpected_error_gives_its_place_back()
    {
        Assert.SkipUnless(ScreenStream.IsAvailable, ScreenStream.UnavailableReason ?? "libopenh264 fehlt");
        using var relay = new ScreenRelay(new Lines(), maxSessions: 1, keep: TimeSpan.FromMinutes(1));
        var owner = Guid.NewGuid();
        using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(30));
        var handle = relay.AddKeptForTests(owner, new KeptInfo(Guid.NewGuid(), "box", "test"), Guid.NewGuid(), watched: true, run: Task.FromException(new NotSupportedException("made up")));

        Assert.NotNull(await relay.EndKeptAsync(owner, handle));

        await AssertPlaceIsFreeAsync(relay, cts.Token);
    }
}

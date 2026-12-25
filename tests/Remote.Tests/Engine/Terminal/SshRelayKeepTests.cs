using System.Net.WebSockets;
using System.Text;
using System.Text.Json;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Logging.Abstractions;
using Remote.Integrations;
using Remote.Integrations.Display;
using Remote.Integrations.Ssh;

namespace Remote.Tests.Engine.Terminal;

/// <summary>
/// A kept shell (docs/SESSION-KEEP.md): it lives on without a browser, its output waits in a capped ring, one browser at a time and only its person's; unknown and foreign answer alike; it ends by the person, the shell,
/// the time or the limit. The same list as the pictures (<see cref="KeptSessions"/>). The computer is in memory.
/// </summary>
public sealed class SshRelayKeepTests
{
    private static readonly TimeSpan Wait = TimeSpan.FromSeconds(60);
    private static readonly Guid Me = Guid.NewGuid(), Other = Guid.NewGuid(), Connection = Guid.NewGuid();

    private sealed class Lines : ILogger<SshRelay>
    {
        public readonly List<string> Said = [];
        public IDisposable? BeginScope<TState>(TState state) where TState : notnull => null;
        public bool IsEnabled(LogLevel logLevel) => true;
        public void Log<TState>(LogLevel logLevel, EventId eventId, TState state, Exception? exception, Func<TState, Exception?, string> formatter) { lock (Said) Said.Add(formatter(state, exception)); }
    }

    private sealed class World
    {
        public readonly List<FakeSshSession> Computers = [];
        public readonly KeptSessions List;
        public readonly ScreenRelay Screens;
        public readonly SshRelay Relay;
        public readonly Lines Log = new();

        public World(TimeSpan? keep = null, bool off = false, FakeSshSession? first = null)
        {
            List = new KeptSessions(NullLogger.Instance, off ? null : keep ?? TimeSpan.FromMinutes(5));
            var registry = new SessionRegistry();
            Screens = new ScreenRelay(NullLogger<ScreenRelay>.Instance, registry: registry, kept: List);
            Relay = new SshRelay(Log, () => { var c = Computers.Count == 0 && first is not null ? first : new FakeSshSession(); Computers.Add(c); return c; }, registry: registry, kept: List);
        }

        public FakeSshSession Computer => Computers[^1];

        public static SshTarget Target(Guid owner, string? slot = null, SshLaunch? launch = null) =>
            new(owner, new SshConnectOptions("ziel", 22, "tester", "geheim", 100, 30), null, null, (_, _) => Task.CompletedTask, slot ?? Guid.NewGuid().ToString(), launch, "box", Connection, 0, new KeptInfo(Connection, "box", "Test"));

        public async Task<Browser> OpenAsync(Guid owner, SshTarget? target = null, string? resume = null, string? take = null, Func<CancellationToken, Task<bool>>? alive = null, Guid appSession = default)
        {
            var (browser, server) = await SshRelayTests.SocketPairAsync();
            var run = Relay.RunAsync(server, resume is null && take is null ? target ?? Target(owner) : null, alive ?? SshRelayTests.Alive, CancellationToken.None, owner: owner, appSession: appSession, resume: resume, takeHandle: take);
            return new Browser(browser, run);
        }
    }

    private sealed class Browser(WebSocket socket, Task run)
    {
        public WebSocket Socket => socket;
        public Task Run => run;

        public async Task<byte[]> NextAsync()
        {
            using var cts = new CancellationTokenSource(Wait);
            var buffer = new byte[400 * 1024];
            var used = 0;
            while (true)
            {
                var r = await socket.ReceiveAsync(buffer.AsMemory(used), cts.Token);
                if (r.MessageType == WebSocketMessageType.Close) return [];
                used += r.Count;
                if (r.EndOfMessage) return buffer[..used];
            }
        }

        public async Task<byte[]> UntilAsync(byte kind)
        {
            while (true)
            {
                var m = await NextAsync();
                Assert.NotEmpty(m);
                if (m[0] == kind) return m;
            }
        }

        /// <summary>The first messages of a kept session: Ready, then how to get it back.</summary>
        public async Task<(string Token, string Handle)> KeptAsync()
        {
            await UntilAsync(SshProtocol.FromReady);
            var s = SshRelayTests.Body(await UntilAsync(SshProtocol.FromSession));
            return (s.GetProperty("token").GetString()!, s.GetProperty("handle").GetString()!);
        }

        public async Task LeaveAsync()
        {
            await socket.CloseAsync(WebSocketCloseStatus.NormalClosure, null, CancellationToken.None).WaitAsync(Wait);
            await run.WaitAsync(Wait);
        }
    }

    private static ValueTask Say(FakeSshSession computer, string text) => computer.Output.Writer.WriteAsync(Encoding.UTF8.GetBytes(text));
    private static string Text(byte[] message) => Encoding.UTF8.GetString(message, 1, message.Length - 1);
    private static int Code(byte[] end) => SshRelayTests.Body(end).GetProperty("code").GetInt32();

    private static async Task Until(Func<bool> done)
    {
        for (var i = 0; i < 1500 && !done(); i++) await Task.Delay(20);
        Assert.True(done());
    }

    [Fact]
    public async Task A_browser_that_leaves_does_not_end_the_shell_and_gets_what_came_meanwhile_once()
    {
        var w = new World();
        var first = await w.OpenAsync(Me);
        var (token, handle) = await first.KeptAsync();
        await Say(w.Computer, "eins\n");
        Assert.Equal("eins\n", Text(await first.UntilAsync(SshProtocol.FromShellData)));
        await first.LeaveAsync();

        Assert.False(w.Computer.Disposed);
        Assert.Equal(1, w.List.DetachedCount);
        Assert.Equal(handle, Assert.Single(w.Screens.ListKept(Me, Connection)).Handle);          // one list for pictures and terminals
        await Say(w.Computer, "zwei\n");
        await Say(w.Computer, "drei\n");

        var back = await w.OpenAsync(Me, resume: token);
        Assert.Equal(SshProtocol.FromReady, (await back.NextAsync())[0]);
        Assert.Equal(SshProtocol.FromSession, (await back.NextAsync())[0]);
        var replay = await back.NextAsync();
        Assert.Equal(SshProtocol.FromReplay, replay[0]);
        var seen = Text(replay);
        if (!seen.EndsWith("drei\n")) seen += Text(await back.UntilAsync(SshProtocol.FromShellData));
        await Say(w.Computer, "vier\n");
        while (!seen.EndsWith("vier\n")) seen += Text(await back.UntilAsync(SshProtocol.FromShellData));
        Assert.Equal("eins\nzwei\ndrei\nvier\n", seen);          // nothing twice, nothing lost
        Assert.Single(w.Computers);                              // no new login

        await SshRelayTests.SendAsync(back.Socket, SshProtocol.ToShellResize, 0, 100, 0, 30);
        await Until(() => w.Computer.Resizes.Count == 2);
        Assert.Equal([(100, 29), (100, 30)], w.Computer.Resizes);          // the same size: nudged, so a full-screen program draws again
        Assert.DoesNotContain(w.Log.Said, line => line.Contains("eins") || line.Contains("geheim") || line.Contains(token));
    }

    [Fact]
    public async Task The_person_ends_it_and_nothing_is_kept()
    {
        var w = new World();
        var browser = await w.OpenAsync(Me);
        var (token, _) = await browser.KeptAsync();
        await SshRelayTests.SendAsync(browser.Socket, SshProtocol.ToShellEnd);
        await browser.Run.WaitAsync(Wait);
        Assert.True(w.Computer.Disposed);
        Assert.Empty(w.Screens.ListKept(Me, Connection));
        var again = await w.OpenAsync(Me, resume: token);
        Assert.Equal(SshProtocol.EndGone, Code(await again.UntilAsync(SshProtocol.FromEnd)));
    }

    [Fact]
    public async Task Without_keeping_the_shell_ends_with_the_browser_and_no_token_is_given()
    {
        var w = new World(off: true);
        var browser = await w.OpenAsync(Me);
        await browser.UntilAsync(SshProtocol.FromReady);
        await Say(w.Computer, "x");
        Assert.Equal(SshProtocol.FromShellData, (await browser.NextAsync())[0]);          // no "kept" message before the output
        await browser.LeaveAsync();
        Assert.True(w.Computer.Disposed);
        Assert.Empty(w.Screens.ListKept(Me, Connection));
    }

    [Fact]
    public async Task A_tmux_session_is_not_kept_the_target_keeps_it()
    {
        var w = new World(first: new FakeSshSession { ProbeOutput = "julos-probe prog=1 dir=1 tmux=1\n" });
        var launch = new SshLaunch("claude", "", true, "");
        var browser = await w.OpenAsync(Me, World.Target(Me, launch: launch));
        var ready = SshRelayTests.Body(await browser.UntilAsync(SshProtocol.FromReady));
        Assert.Equal("tmux", ready.GetProperty("keep").GetString());
        await browser.LeaveAsync();
        Assert.True(w.Computer.Disposed);
    }

    [Fact]
    public async Task Unknown_foreign_and_another_kind_get_the_same_answer()
    {
        var w = new World();
        var mine = await w.OpenAsync(Me);
        var (token, handle) = await mine.KeptAsync();
        await mine.LeaveAsync();
        var picture = w.Screens.AddKeptForTests(Me, new KeptInfo(Connection, "pc", "Test"), Guid.NewGuid(), watched: false);

        var answers = new List<byte[]>();
        foreach (var (who, resume, take) in new (Guid, string?, string?)[] { (Me, "nothing-of-the-kind", null), (Other, token, null), (Other, null, handle), (Me, null, "nothing"), (Me, null, picture) })
        {
            var b = await w.OpenAsync(who, resume: resume, take: take);
            answers.Add(await b.NextAsync());
            Assert.Empty(await b.NextAsync());          // then only the close: no output of anyone
        }

        Assert.All(answers, a => Assert.Equal(answers[0], a));
        Assert.Equal(SshProtocol.EndGone, Code(answers[0]));
        Assert.Empty(w.Screens.ListKept(Other, Connection));
        Assert.Null(w.Screens.FindKept(Other, handle));
        Assert.Null(await w.Screens.EndKeptAsync(Other, handle));
        Assert.False(w.Computer.Disposed);
    }

    [Fact]
    public async Task One_browser_at_a_time_a_take_tells_the_old_one_and_its_token_never_takes_it_back()
    {
        var w = new World();
        var first = await w.OpenAsync(Me);
        var (token, handle) = await first.KeptAsync();
        var second = await w.OpenAsync(Me, take: handle);
        Assert.Equal(SshProtocol.EndTaken, Code(await first.UntilAsync(SshProtocol.FromEnd)));
        var (newToken, _) = await second.KeptAsync();
        Assert.NotEqual(token, newToken);
        await Say(w.Computer, "nur fuer den neuen");
        Assert.Equal("nur fuer den neuen", Text(await second.UntilAsync(SshProtocol.FromShellData)));

        var old = await w.OpenAsync(Me, resume: token);
        Assert.Equal(SshProtocol.EndTaken, Code(await old.NextAsync()));
        Assert.False(w.Computer.Disposed);
    }

    [Fact]
    public async Task What_waits_is_capped_and_the_shell_is_never_held_up()
    {
        var w = new World();
        var browser = await w.OpenAsync(Me);
        var (token, _) = await browser.KeptAsync();
        await SshRelayTests.SendAsync(browser.Socket, SshProtocol.ToShellPause);          // it asked to pause and then went away
        await browser.LeaveAsync();

        var line = new string('a', 1022) + "\r\n";
        await Say(w.Computer, "\x1b[?1049h");
        for (var i = 0; i < 1024; i++) await Say(w.Computer, line);
        await Say(w.Computer, "ende\r\n");
        await Until(() => !w.Computer.Output.Reader.TryPeek(out _));
        await Task.Delay(200);

        var back = await w.OpenAsync(Me, resume: token);
        var replay = Text(await back.UntilAsync(SshProtocol.FromReplay));
        Assert.InRange(replay.Length, TerminalRing.Capacity - 2048, TerminalRing.Capacity + 64);
        Assert.StartsWith("\x1b[?1049haaa", replay);          // the dropped part switched the second screen on
        Assert.EndsWith("ende\r\n", replay);
    }

    [Fact]
    public async Task It_ends_after_the_keep_time_and_when_the_shell_ends()
    {
        var w = new World(TimeSpan.FromSeconds(2));
        var one = await w.OpenAsync(Me);
        await one.KeptAsync();
        await one.LeaveAsync();
        var timed = w.Computer;
        Assert.False(timed.Disposed);
        await Until(() => timed.Disposed);
        Assert.Empty(w.Screens.ListKept(Me, Connection));

        var two = await w.OpenAsync(Me);
        await two.KeptAsync();
        await two.LeaveAsync();
        var shell = w.Computer;
        shell.Output.Writer.Complete();
        await Until(() => shell.Disposed);
        Assert.Empty(w.Screens.ListKept(Me, Connection));
    }

    [Fact]
    public async Task Signing_out_ends_a_waiting_shell()
    {
        var signedIn = true;
        var w = new World();
        var browser = await w.OpenAsync(Me, alive: _ => Task.FromResult(Volatile.Read(ref signedIn)), appSession: Guid.NewGuid());
        await browser.KeptAsync();
        await browser.LeaveAsync();
        Volatile.Write(ref signedIn, false);
        await Until(() => w.Computer.Disposed);
    }

    [Fact]
    public async Task At_most_four_of_a_person_wait_the_oldest_ends_first_and_another_persons_stay()
    {
        var w = new World();
        var theirs = await w.OpenAsync(Other);
        await theirs.KeptAsync();
        await theirs.LeaveAsync();
        for (var i = 0; i < 5; i++)
        {
            var b = await w.OpenAsync(Me);
            await b.KeptAsync();
            await b.LeaveAsync();
            await Task.Delay(30);
        }

        await Until(() => w.Computers[1].Disposed);
        Assert.Equal(4, w.Screens.ListKept(Me, Connection).Count);
        Assert.Single(w.Screens.ListKept(Other, Connection));
        Assert.False(w.Computers[0].Disposed);
    }

    [Fact]
    public async Task A_new_shell_in_the_same_slot_replaces_the_waiting_one()
    {
        var w = new World();
        var a = await w.OpenAsync(Me, World.Target(Me, "slot-1"));
        await a.KeptAsync();
        await a.LeaveAsync();
        var old = w.Computer;
        var b = await w.OpenAsync(Me, World.Target(Me, "slot-1"));
        await b.KeptAsync();
        await Until(() => old.Disposed);
        Assert.Single(w.Screens.ListKept(Me, Connection));
    }

    [Fact]
    public void The_ring_keeps_the_last_bytes_starts_at_a_line_and_is_emptied_at_the_end()
    {
        var ring = new TerminalRing(16);
        ring.Append("abc\n"u8);
        Assert.Equal("abc\n", Encoding.UTF8.GetString(ring.Snapshot()));
        ring.Append("\x1b[?25l"u8);
        ring.Append("zeile eins\nzwei ä\n"u8);
        Assert.Equal("\x1b[?25lzwei ä\n", Encoding.UTF8.GetString(ring.Snapshot()));
        ring.Clear();
        Assert.Empty(ring.Snapshot());
        Assert.Equal(0, ring.Length);
    }
}

using System.Net;
using System.Net.WebSockets;
using Base.Data;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;
using Remote.Integrations;
using Remote.Integrations.Display;
using Remote.Integrations.Display.Rdp;
using Remote.Integrations.Ssh;
using Remote.Tests.Engine.Terminal;

namespace Remote.Tests.Sessions;

/// <summary>
/// A person whose access ends loses the sessions of this app at once (C-32): running and waiting desktops and terminals and the tickets that wait. Their stored things stay, unreadable while the access is ended.
/// The computers are in memory. Needs the test database (BASE_TEST_DB).
/// </summary>
public sealed class AccessEndTests
{
    private static readonly TimeSpan Wait = TimeSpan.FromSeconds(30);

    private static SshTarget Target(Guid owner, Guid connection) =>
        new(owner, new SshConnectOptions("ziel", 22, "tester", "geheim", 100, 30), null, null, (_, _) => Task.CompletedTask, Guid.NewGuid().ToString(), null, "box", connection, 0, new KeptInfo(connection, "box", "Test"));

    private static async Task<byte[]> UntilAsync(WebSocket browser, byte kind)
    {
        while (true)
        {
            var message = await SshRelayTests.ReceiveAsync(browser);
            Assert.NotEmpty(message);
            if (message[0] == kind) return message;
        }
    }

    private static async Task Until(Func<bool> done)
    {
        for (var i = 0; i < 1000 && !done(); i++) await Task.Delay(20);
        Assert.True(done());
    }

    [Fact]
    public async Task Running_and_waiting_terminals_of_a_blocked_person_end_at_once()
    {
        await using var kit = await AppKit.StartAsync();
        var person = await kit.AddPersonAsync("Test Member", "member");
        var other = await kit.AddPersonAsync("Test Other", "member");
        var registry = kit.App.Services.GetRequiredService<SessionRegistry>();
        var list = kit.App.Services.GetRequiredService<HeldSessions>();
        var relay = new SshRelay(NullLogger<SshRelay>.Instance, () => new FakeSshSession(), registry: registry, kept: list);
        var connection = Guid.NewGuid();

        async Task<(WebSocket Browser, Task Run, string Token)> OpenAsync(Guid owner)
        {
            var (browser, server) = await SshRelayTests.SocketPairAsync();
            var run = relay.RunAsync(server, Target(owner, connection), SshRelayTests.Alive, CancellationToken.None, owner: owner);
            var kept = SshRelayTests.Body(await UntilAsync(browser, SshProtocol.FromSession));
            return (browser, run, kept.GetProperty("token").GetString()!);
        }

        var watched = await OpenAsync(person.Id);
        var waiting = await OpenAsync(person.Id);
        await waiting.Browser.CloseAsync(WebSocketCloseStatus.NormalClosure, null, CancellationToken.None).WaitAsync(Wait);
        await waiting.Run.WaitAsync(Wait);
        var theirs = await OpenAsync(other.Id);

        await Blocking.BlockAsync(kit, person.Id);

        await UntilAsync(watched.Browser, SshProtocol.FromEnd);
        await Until(() => registry.CountOf(person.Id) == 0 && relay.LiveOf(person.Id, connection) is null);
        Assert.Empty(list.List(person.Id, connection));
        Assert.Single(list.List(other.Id, connection));

        var (again, socket) = await SshRelayTests.SocketPairAsync();
        var resumed = relay.RunAsync(socket, null, SshRelayTests.Alive, CancellationToken.None, owner: person.Id, resume: waiting.Token);
        Assert.Equal(SshProtocol.EndGone, SshRelayTests.Body(await UntilAsync(again, SshProtocol.FromEnd)).GetProperty("code").GetInt32());
    }

    [Fact]
    public async Task Held_and_running_desktops_and_waiting_tickets_of_a_blocked_person_end()
    {
        await using var kit = await AppKit.StartAsync();
        var person = await kit.AddPersonAsync("Test Member", "member");
        var relay = kit.App.Services.GetRequiredService<ScreenRelay>();
        var registry = kit.App.Services.GetRequiredService<SessionRegistry>();
        var screens = kit.App.Services.GetRequiredService<ScreenTickets>();
        var terminals = kit.App.Services.GetRequiredService<SshTickets>();
        var connection = Guid.NewGuid();
        var appSession = Guid.NewGuid();
        relay.AddKeptForTests(person.Id, new KeptInfo(connection, "pc", "Test"), appSession, watched: true);
        relay.AddKeptForTests(person.Id, new KeptInfo(connection, "pc", "Test"), appSession, watched: false);
        // a desktop that is not kept (no info, or keeping switched off) holds only its place
        var stopped = false;
        registry.TryOpen(person.Id, "running", () => stopped = true);
        var take = screens.CreateKept(person.Id, new KeptTake("made-up-handle", appSession))!;
        var terminal = terminals.Create(person.Id, Target(person.Id, connection))!;

        await Blocking.BlockAsync(kit, person.Id);

        Assert.True(stopped);
        await Until(() => relay.ListKept(person.Id, connection).Count == 0 && relay.DetachedCount == 0);
        Assert.Null(screens.Redeem(take, person.Id, appSession));
        Assert.Null(terminals.Take(terminal, person.Id));
    }

    [Fact]
    public async Task The_stored_things_of_a_blocked_person_stay_and_cannot_be_read()
    {
        await using var kit = await AppKit.StartAsync();
        var person = await kit.AddPersonAsync("Test Member", "member");
        var db = kit.App.Services.GetRequiredService<DataSources>();
        await db.Write.ExecAsync("insert into picture_off (user_id) values ($1)", default, person.Id);
        Assert.Equal(HttpStatusCode.OK, (await kit.Client.SendAsync(kit.Get("/api/remote/pins", person.Token))).StatusCode);

        await Blocking.BlockAsync(kit, person.Id);

        Assert.Equal(HttpStatusCode.Unauthorized, (await kit.Client.SendAsync(kit.Get("/api/remote/pins", person.Token))).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await kit.Client.SendAsync(kit.Get("/api/remote/key-rows", person.Token))).StatusCode);
        Assert.Single(await db.Read.QueryAsync("select 1 from picture_off where user_id = $1", r => r.GetInt32(0), default, person.Id));
    }
}

using System.Text.Json;
using Base.Service;
using Microsoft.Extensions.Logging.Abstractions;
using Remote.Connections;
using Remote.Integrations.Ssh;
using Remote.Sessions;

namespace Remote.Tests.Connections;

/// <summary>Quick connect (wave W2): a target and a login typed to connect once. The login lives in the server's memory only, the answer holds none, nothing reaches the vault, and it is the person's own.</summary>
public class QuickConnectTests
{
    private const string Secret = "quick-made-up-pw-7";
    private static readonly Remote.Integrations.JulOs.JulOsAccess OtherPerson = FakeDoors.Access with { Sub = "00000000-0000-4000-8000-000000000002" };

    private readonly FakeDoors _doors = new();
    private readonly QuickConnections _store = new();
    private readonly ConnectionBook _book;

    public QuickConnectTests() => _book = new ConnectionBook(_doors, _store);

    private static QuickInput Ssh() => new("ssh", "192.0.2.30", 2222, "bob", Secret);

    private StoredConnection Make(QuickInput input)
    {
        var (value, typed, check) = input.ToInput().Clean();
        Assert.True(check.Ok);
        return new StoredConnection(value, typed);
    }

    [Fact]
    public void It_is_checked_as_a_saved_connection_is()
    {
        Assert.Null(Ssh().ToInput().Clean().Check.Error);
        Assert.Equal("invalid", (new QuickInput("telnet", "192.0.2.30") ).ToInput().Clean().Check.Error!.Fields!["kind"]);
        Assert.Equal("invalid", (Ssh() with { Address = "bad host/path" }).ToInput().Clean().Check.Error!.Fields!["address"]);
        Assert.Equal("required", (Ssh() with { Address = "" }).ToInput().Clean().Check.Error!.Fields!["address"]);
        Assert.Equal("out_of_range", (Ssh() with { Port = 0 }).ToInput().Clean().Check.Error!.Fields!["port"]);
        Assert.Equal("too_long", (Ssh() with { User = new string('u', 65) }).ToInput().Clean().Check.Error!.Fields!["user"]);
        Assert.Equal(22, (Ssh() with { Port = null }).ToInput().Clean().Value.Port);
    }

    [Fact]
    public async Task A_quick_connection_is_kept_in_memory_and_never_in_the_vault()
    {
        var made = _book.AddQuick(FakeDoors.Access, Make(Ssh()));
        Assert.True(made.Ok);
        Assert.Empty(_doors.Vault);
        Assert.DoesNotContain(_doors.Calls, c => c.StartsWith("put"));
        var open = (await _book.OpenAsync(FakeDoors.Access, made.Value, default));
        Assert.True(open.Ok);
        Assert.Equal((Secret, "192.0.2.30", 2222, "bob"), (open.Value.Secret.Password, open.Value.Connection.Address, open.Value.Connection.Port, open.Value.Connection.User));
        var read = (await _book.ReadAsync(FakeDoors.Access, made.Value, default)).Value;
        Assert.True(read.Quick);
        Assert.True(read.Connection.HasPassword);           // only that one is held, never the word itself
        Assert.Empty((await _book.ListAsync(FakeDoors.Access, default)).Value.Connections);      // it is not in the list
    }

    [Fact]
    public void The_answer_and_the_ticket_reply_hold_no_secret()
    {
        var reply = JsonSerializer.Serialize(new QuickReply(Guid.NewGuid(), "ssh"));
        Assert.DoesNotContain(Secret, reply);
        Assert.DoesNotContain("192.0.2.30", reply);
        Assert.DoesNotContain("bob", reply);
        Assert.DoesNotContain(Secret, Ssh().ToInput().Clean().Typed.ToString());              // the secret never prints itself
    }

    [Fact]
    public async Task The_ticket_holds_the_password_in_the_server_memory_only()
    {
        var made = _book.AddQuick(FakeDoors.Access, Make(Ssh())).Value;
        var stored = (await _book.OpenAsync(FakeDoors.Access, made, default)).Value;
        var terminals = new SshTickets(TimeProvider.System);
        var planner = new SessionPlanner(new ScreenTickets(TimeProvider.System), terminals, new TrustWriter(null!, null!, null!, null!, NullLogger<TrustWriter>.Instance));
        var user = Guid.NewGuid();
        var session = Guid.NewGuid();
        var caller = new Caller(user, "user", "alice", "en", "auto", null, session, "token", false);
        var reply = planner.Plan(caller, new ClientInfo("", null), stored, "192.0.2.30", new TicketBody(made), new SessionLimits(60, 4, false, null!, Remote.Integrations.RemoteOutbound.Strict));
        Assert.True(reply.Ok, reply.Error?.Code);
        var json = JsonSerializer.Serialize(reply.Value);
        Assert.DoesNotContain(Secret, json);
        Assert.DoesNotContain("bob", json);
        var target = terminals.Take(reply.Value.Ticket, user, session)!;
        Assert.Equal(Secret, target.Options.Password);                    // in the ticket, in memory
        Assert.Equal("192.0.2.30", target.Options.Host);
        Assert.Empty(_doors.Vault);
    }

    [Fact]
    public async Task An_empty_password_asks_in_the_session_like_a_connection_that_asks_each_time()
    {
        var made = _book.AddQuick(FakeDoors.Access, Make(Ssh() with { Password = "" })).Value;
        var read = (await _book.ReadAsync(FakeDoors.Access, made, default)).Value.Connection;
        Assert.True(read.AskEachTime);
        Assert.False(read.HasPassword);
    }

    [Fact]
    public async Task It_belongs_to_the_person_who_made_it_and_cannot_be_changed_or_deleted_as_a_saved_one()
    {
        var made = _book.AddQuick(FakeDoors.Access, Make(Ssh())).Value;
        Assert.Equal("connections.not_found", (await _book.OpenAsync(OtherPerson, made, default)).Error!.Code);          // another person's id is not found
        Assert.Equal("connections.not_found", (await _book.DeleteAsync(FakeDoors.Access, made, default)).Error!.Code);
        var save = await _book.SaveAsync(FakeDoors.Access, new ConnectionInput(made, 1, "Renamed", "ssh", Address: "192.0.2.30"), default);
        Assert.False(save.Ok);
        Assert.Empty(_doors.Vault);
        // what the session writes back (the trust of the first use, a setting) goes to the memory, not to the vault
        Assert.True((await _book.RememberTrustAsync(FakeDoors.Access, made, TrustKind.HostKey, "SHA256:abc", default)).Ok);
        Assert.Equal("SHA256:abc", (await _book.OpenAsync(FakeDoors.Access, made, default)).Value.Connection.HostKey);
        Assert.Empty(_doors.Vault);
        Assert.DoesNotContain(_doors.Calls, c => c.StartsWith("put"));
    }

    [Fact]
    public void It_is_forgotten_after_a_while_and_a_person_has_a_limit()
    {
        var clock = new Clock();
        var store = new QuickConnections(clock);
        var stored = Make(Ssh());
        var id = Guid.NewGuid();
        store.Add("a", stored with { Connection = stored.Connection with { Id = id } });
        clock.Now += QuickConnections.Life - TimeSpan.FromMinutes(1);
        Assert.NotNull(store.Get("a", id));                          // used: the time starts again
        clock.Now += QuickConnections.Life - TimeSpan.FromMinutes(1);
        Assert.NotNull(store.Get("a", id));
        clock.Now += QuickConnections.Life + TimeSpan.FromMinutes(1);
        Assert.Null(store.Get("a", id));
        Assert.Equal(0, store.Count);

        for (var i = 0; i < QuickConnections.MaxPerPerson + 3; i++) store.Add("a", stored with { Connection = stored.Connection with { Id = Guid.NewGuid(), Address = "192.0.2." + (i + 1) } });
        Assert.Equal(QuickConnections.MaxPerPerson, store.Count);              // full: the least recently seen goes, nobody is locked out
        store.Add("b", stored with { Connection = stored.Connection with { Id = Guid.NewGuid() } });
        Assert.Equal(QuickConnections.MaxPerPerson + 1, store.Count);
    }

    [Fact]
    public void The_same_target_again_reuses_the_entry_and_a_full_person_loses_the_least_recently_seen()
    {
        var clock = new Clock();
        var store = new QuickConnections(clock);
        StoredConnection Of(string address) { var s = Make(Ssh() with { Address = address }); return s with { Connection = s.Connection with { Id = Guid.NewGuid() } }; }
        var first = store.Add("a", Of("192.0.2.1"));
        Assert.Equal(first, store.Add("a", Of("192.0.2.1")));                 // a reload or a double click: no duplicate
        Assert.Equal(1, store.Count);
        var ids = new List<Guid> { first };
        for (var i = 2; i <= QuickConnections.MaxPerPerson; i++) { clock.Now += TimeSpan.FromMinutes(1); ids.Add(store.Add("a", Of("192.0.2." + i))); }
        clock.Now += TimeSpan.FromMinutes(1);
        Assert.NotNull(store.Get("a", first));                                // the first is used again: the second is now the oldest
        var added = store.Add("a", Of("192.0.2.200"));
        Assert.Equal(QuickConnections.MaxPerPerson, store.Count);
        Assert.Null(store.Get("a", ids[1]));
        Assert.NotNull(store.Get("a", added));
        Assert.NotNull(store.Get("a", first));
    }

    [Fact]
    public async Task Any_access_forgets_what_is_expired_and_a_write_to_a_forgotten_one_is_not_found()
    {
        var clock = new Clock();
        var store = new QuickConnections(clock);
        var book = new ConnectionBook(_doors, store);
        var id = book.AddQuick(FakeDoors.Access, Make(Ssh())).Value;
        var other = book.AddQuick(FakeDoors.Access, Make(Ssh() with { Address = "192.0.2.31" })).Value;
        clock.Now += QuickConnections.Life + TimeSpan.FromMinutes(1);
        Assert.Null(store.Get("someone-else", Guid.NewGuid()));              // another person's lookup still sweeps
        Assert.Equal(0, store.Count);
        var write = await book.RememberTrustAsync(FakeDoors.Access, other, TrustKind.HostKey, "SHA256:abc", default);
        Assert.False(write.Ok);
        Assert.Empty(_doors.Vault);
        Assert.NotEqual(id, other);
    }

    private sealed class Clock : TimeProvider
    {
        public DateTimeOffset Now { get; set; } = new(2026, 1, 1, 0, 0, 0, TimeSpan.Zero);
        public override DateTimeOffset GetUtcNow() => Now;
    }
}

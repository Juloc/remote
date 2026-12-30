using System.Text.Json;
using Base.Service;
using Remote.Connections;
using Remote.Integrations;
using Remote.Integrations.Display;
using Remote.Integrations.Display.Rdp.Drive;
using Remote.Integrations.Ssh;
using Remote.Sessions;

namespace Remote.Tests.Sessions;

/// <summary>What a session opens with: the login goes into the ticket on the server and nowhere else, and the answer to the browser holds no secret and no address.</summary>
public sealed class SessionPlannerTests
{
    private const string StoredPassword = "stored-pw-made-up", TypedPassword = "typed-pw-made-up", Host = "192.0.2.44";
    private static readonly Guid User = Guid.NewGuid(), Browser = Guid.NewGuid(), Id = Guid.NewGuid();
    private static readonly Caller Person = new(User, "member", "Test", "en", "auto", null, Browser, "form-token", false);
    private static readonly ClientInfo Client = new("192.0.2.7", "test agent", "192.0.2.7");
    private static readonly SessionLimits Limits = new(300, 8, false, DriveRoot.Off, RemoteOutbound.Strict);

    private static (SessionPlanner Planner, SshTickets Terminals) Make()
    {
        var clock = TimeProvider.System;
        var terminals = new SshTickets(clock);
        return (new SessionPlanner(new ScreenTickets(clock), terminals, new TrustWriter(null!, null!, null!, null!, null!)), terminals);
    }

    private static StoredConnection Ssh(bool ask = false, string password = StoredPassword) =>
        new(new Connection(Id, "Box", "ssh", null, Host, 22, "bob", "", "", "de", "", false, false, true, false, "shell", "", false, "", ask, password.Length > 0, false, null, null), new ConnectionSecret(password, "", ""));

    [Fact]
    public void A_stored_key_needs_no_password_and_goes_only_into_the_ticket()
    {
        var (planner, terminals) = Make();
        var stored = new StoredConnection(Ssh(password: "").Connection, new ConnectionSecret("", "-----BEGIN PRIVATE KEY-----\nmade-up\n-----END PRIVATE KEY-----", "made-up-phrase"));
        var result = planner.Plan(Person, Client, stored, Host, new TicketBody(Id), Limits);
        Assert.True(result.Ok);
        var json = JsonSerializer.Serialize(result.Value);
        Assert.DoesNotContain("made-up", json);
        var target = terminals.Take(result.Value.Ticket, User, Browser)!;
        Assert.Contains("made-up", target.Options.PrivateKey);
        Assert.Equal("made-up-phrase", target.Options.Passphrase);
    }

    [Fact]
    public void The_answer_holds_no_secret_and_no_address_and_the_ticket_holds_the_login()
    {
        var (planner, terminals) = Make();
        var result = planner.Plan(Person, Client, Ssh(), Host, new TicketBody(Id, Cols: 100, Rows: 30), Limits);
        Assert.True(result.Ok);
        var json = JsonSerializer.Serialize(result.Value);
        Assert.DoesNotContain(StoredPassword, json);
        Assert.DoesNotContain(Host, json);
        var target = terminals.Take(result.Value.Ticket, User, Browser)!;
        Assert.Equal(StoredPassword, target.Options.Password);
        Assert.Equal(Host, target.Options.Host);
    }

    [Fact]
    public void A_password_typed_now_wins_and_a_connection_that_asks_each_time_needs_one()
    {
        var (planner, terminals) = Make();
        var typed = planner.Plan(Person, Client, Ssh(), Host, new TicketBody(Id, Password: TypedPassword), Limits);
        Assert.Equal(TypedPassword, terminals.Take(typed.Value.Ticket, User, Browser)!.Options.Password);
        Assert.DoesNotContain(TypedPassword, JsonSerializer.Serialize(typed.Value));

        var none = planner.Plan(Person, Client, Ssh(ask: true, password: ""), Host, new TicketBody(Id), Limits);
        Assert.False(none.Ok);
        Assert.Equal(SessionPlanner.PasswordNeeded, none.Error!.Code);
    }

    [Fact]
    public void The_ticket_is_bound_to_the_person_and_the_session_of_the_browser()
    {
        var (planner, terminals) = Make();
        var ticket = planner.Plan(Person, Client, Ssh(), Host, new TicketBody(Id), Limits).Value.Ticket;
        Assert.Null(terminals.Take(ticket, Guid.NewGuid(), Browser));
        var again = planner.Plan(Person, Client, Ssh(), Host, new TicketBody(Id), Limits).Value.Ticket;
        Assert.Null(terminals.Take(again, User, Guid.NewGuid()));
    }

    [Fact]
    public void What_a_terminal_starts_comes_from_the_stored_connection_only()
    {
        var (planner, terminals) = Make();
        var stored = Ssh() with { Connection = Ssh().Connection with { Program = "custom", Command = "htop" } };
        var ticket = planner.Plan(Person, Client, stored, Host, new TicketBody(Id), Limits).Value.Ticket;
        Assert.Equal("htop", terminals.Take(ticket, User, Browser)!.Launch!.Custom);
    }

    [Theory]
    [InlineData("vnc", "SHA256:AA:BB", null)]           // forgotten: the ticket asks for no certificate
    [InlineData("vnc", "SHA256:CC:DD", "SHA256:AA:BB")] // not the one that is remembered: it stands
    [InlineData("rdp", "SHA256:AA:BB", "SHA256:AA:BB")] // RDP always goes through TLS: nothing to forget
    public void Only_a_VNC_certificate_that_is_named_exactly_is_forgotten(string kind, string named, string? left)
    {
        Assert.SkipUnless(ScreenStream.IsAvailable, ScreenStream.UnavailableReason ?? "libopenh264 fehlt");
        var screens = new ScreenTickets(TimeProvider.System);
        var planner = new SessionPlanner(screens, new SshTickets(TimeProvider.System), new TrustWriter(null!, null!, null!, null!, null!));
        var stored = Ssh() with { Connection = Ssh().Connection with { Kind = kind, CertFingerprint = "SHA256:AA:BB" } };

        var reply = planner.Plan(Person, Client, stored, Host, new TicketBody(Id, "made-up", ForgetCert: named), Limits);

        Assert.True(reply.Ok, reply.Error?.Code);
        Assert.Equal(left, screens.Take(reply.Value.Ticket, User, Browser)!.Trust!.Stored);
    }

    [Fact]
    public void Every_kind_of_session_gets_the_rules_of_the_settings_so_nothing_connects_unjudged()
    {
        var clock = TimeProvider.System;
        var screens = new ScreenTickets(clock);
        var terminals = new SshTickets(clock);
        var planner = new SessionPlanner(screens, terminals, new TrustWriter(null!, null!, null!, null!, null!));
        var rules = RemoteOutbound.Rules(Base.Web.Net.Outbound.ParseNetworks("192.0.2.0/24").Value);
        var limits = Limits with { Network = rules };

        Assert.Same(rules, terminals.Take(planner.Plan(Person, Client, Ssh(), Host, new TicketBody(Id), limits).Value.Ticket, User, Browser)!.Options.Network);
        Assert.SkipUnless(ScreenStream.IsAvailable, ScreenStream.UnavailableReason ?? "libopenh264 fehlt");
        foreach (var kind in new[] { "rdp", "vnc" })
        {
            var stored = Ssh() with { Connection = Ssh().Connection with { Kind = kind } };
            var ticket = planner.Plan(Person, Client, stored, Host, new TicketBody(Id), limits);
            Assert.True(ticket.Ok, ticket.Error?.Message);
            var target = screens.Take(ticket.Value.Ticket, User, Browser)!;
            Assert.Same(rules, kind == "vnc" ? target.Vnc!.Network : target.Options.Network);
        }
    }

    [Theory]
    [InlineData("rdp", "fast", 16)]
    [InlineData("rdp", "auto", 32)]
    [InlineData("rdp", "eco", 32)]
    [InlineData("rdp", null, 32)]
    public void Only_the_fastest_level_makes_an_RDP_session_ask_for_fewer_colours(string kind, string? quality, int depth)
    {
        Assert.SkipUnless(ScreenStream.IsAvailable, ScreenStream.UnavailableReason ?? "libopenh264 fehlt");
        var screens = new ScreenTickets(TimeProvider.System);
        var planner = new SessionPlanner(screens, new SshTickets(TimeProvider.System), new TrustWriter(null!, null!, null!, null!, null!));
        var stored = Ssh() with { Connection = Ssh().Connection with { Kind = kind } };

        var reply = planner.Plan(Person, Client, stored, Host, new TicketBody(Id, Quality: quality), Limits);

        Assert.Equal(depth, screens.Take(reply.Value.Ticket, User, Browser)!.Options.ColorDepth);
    }

    [Fact]
    public void The_level_of_a_ticket_is_one_of_the_known_names()
    {
        Assert.Equal(Enum.GetValues<StreamQuality>().Length, StreamQualityPolicy.Ids.Count);
        Assert.Equal("fast", StreamQualityPolicy.Ids[(int)StreamQuality.Fastest]);
        foreach (var id in StreamQualityPolicy.Ids) Assert.Null(new TicketBody(Id, Quality: id).Check());
        Assert.Null(new TicketBody(Id).Check());
        Assert.NotNull(new TicketBody(Id, Quality: "16").Check());
        Assert.NotNull(new TicketBody(Id, Quality: "Fast").Check());
    }
}

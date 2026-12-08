using Remote.Integrations;

namespace Remote.Tests.Sessions;

/// <summary>The one-time ticket of a session (SEC-04): spent by the first try, bound to the person and to the session of the app that asked, and short-lived.</summary>
public sealed class TicketTests
{
    private sealed class Clock : TimeProvider
    {
        public DateTimeOffset Now { get; set; } = new(2026, 12, 8, 10, 0, 0, TimeSpan.Zero);
        public override DateTimeOffset GetUtcNow() => Now;
    }

    private static readonly Guid Ann = Guid.NewGuid(), Bob = Guid.NewGuid(), Browser = Guid.NewGuid(), Other = Guid.NewGuid();

    [Fact]
    public void A_ticket_opens_once_for_the_person_and_the_session_that_asked()
    {
        var tickets = new Tickets<string>(new Clock());
        var ticket = tickets.Create(Ann, "target", session: Browser)!;
        Assert.Equal("target", tickets.Take(ticket, Ann, Browser));
        Assert.Null(tickets.Take(ticket, Ann, Browser));            // spent
    }

    [Fact]
    public void Another_person_or_another_session_gets_nothing_and_spends_the_ticket()
    {
        var tickets = new Tickets<string>(new Clock());
        var forOther = tickets.Create(Ann, "target", session: Browser)!;
        Assert.Null(tickets.Take(forOther, Bob, Browser));
        Assert.Null(tickets.Take(forOther, Ann, Browser));          // the wrong try spent it
        var forSession = tickets.Create(Ann, "target", session: Browser)!;
        Assert.Null(tickets.Take(forSession, Ann, Other));
        Assert.Null(tickets.Take(forSession, Ann, Browser));
    }

    [Fact]
    public void A_ticket_runs_out_after_thirty_seconds()
    {
        var clock = new Clock();
        var tickets = new Tickets<string>(clock);
        var ticket = tickets.Create(Ann, "target", session: Browser)!;
        clock.Now += Tickets<string>.Lifetime + TimeSpan.FromSeconds(1);
        Assert.Null(tickets.Take(ticket, Ann, Browser));
    }

    [Fact]
    public void A_ticket_cannot_be_guessed_from_another()
    {
        var tickets = new Tickets<string>(new Clock());
        var a = tickets.Create(Ann, "x", session: Browser)!;
        var b = tickets.Create(Ann, "x", session: Browser)!;
        Assert.NotEqual(a, b);
        Assert.True(a.Length >= 20);
    }
}

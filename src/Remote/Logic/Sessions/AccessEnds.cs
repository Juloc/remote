using Base.Accounts;
using Base.Data;
using Remote.Integrations;
using Remote.Integrations.Display;
using Remote.Integrations.Ssh;

namespace Remote.Sessions;

/// <summary>
/// What only this app holds of a person whose access ends (C-32, base <see cref="IAccessEnding"/>): the desktops, terminals and file transfers that run or wait, and the tickets that would open one. All of it lives in memory, so nothing is written
/// through the transaction. The stored connections, keys and settings stay: nobody can read them without a session of the person.
/// </summary>
public sealed class AccessEnds(SessionRegistry registry, ScreenRelay screens, ScreenTickets screenTickets, SshTickets terminalTickets, CopyJobs copies, PersonStops stops) : IAccessEnding
{
    public Task EndAsync(SqlTx tx, Guid person, CancellationToken ct)
    {
        screenTickets.DropOf(person);
        terminalTickets.DropOf(person);
        screens.EndAllOf(person);           // the kept sessions first: they cannot be taken up again from here on
        registry.EndAll(person);            // every session that is open or still connects, kept or not
        copies.StopOf(person);
        stops.End(person);
        return Task.CompletedTask;
    }
}

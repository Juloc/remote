using System.Collections.Concurrent;
using Base.Core;
using Remote.Connections;
using Remote.Integrations.JulOs;
using Remote.Integrations.Ssh;

namespace Remote.Sessions;

/// <summary>
/// The load of the machine of a connection (docs/DECISIONS.md 54): the agent of the machine first (over JulOS), else, for a Linux machine, the SSH connection of a terminal the person has open to it; it never signs in anywhere by itself. Nothing of both: none.
/// </summary>
public sealed class LoadReader(ConnectionBook book, AgentDoor agents, SshRelay terminals)
{
    private const int KeepMs = 60_000, MaxKept = 2000;
    private readonly ConcurrentDictionary<(Guid User, Guid Connection), (long At, Guid? Terminal)> _same = new();

    public async ValueTask<Result<MachineLoad>> ReadAsync(JulOsAccess access, Guid user, Guid connection, CancellationToken ct)
    {
        var host = await book.HostIdAsync(access, connection, ct);
        if (!host.Ok) return host.Error!;
        var agent = await agents.LoadAsync(access, host.Value, ct);
        if (agent is { Ok: true, Value.Available: true }) return agent.Value;
        if (await TerminalOfAsync(access, user, connection, ct) is { } terminal && terminals.LiveOf(user, terminal) is { } live)
        {
            var load = LinuxLoad.Parse(await live.ExecAsync(LinuxLoad.Command, LinuxLoad.Timeout, ct));
            if (load.Available) return load;
        }
        return agent;
    }

    /// <summary>The connection of an open terminal on the same machine; which one belongs together is looked up at most once a minute.</summary>
    private async ValueTask<Guid?> TerminalOfAsync(JulOsAccess access, Guid user, Guid connection, CancellationToken ct)
    {
        if (terminals.LiveOf(user, connection) is not null) return connection;
        if (!terminals.HasLive(user)) return null;
        if (_same.TryGetValue((user, connection), out var known) && Environment.TickCount64 - known.At < KeepMs) return known.Terminal;
        var list = await book.ListAsync(access, ct);
        if (!list.Ok) return null;
        if (_same.Count >= MaxKept) _same.Clear();
        var found = ListFileServers.HereOf(list.Value.Connections, connection);
        _same[(user, connection)] = (Environment.TickCount64, found);
        return found;
    }
}

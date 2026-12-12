using Base.Core;
using Base.Service;
using Remote.Connections;
using Remote.Integrations.JulOs;

namespace Remote.Sessions;

/// <summary>
/// The agent of the machine a connection belongs to, for the window bar of a picture session: health (is there one), the windows, activate, minimize, close, the programs and their start (docs/PLAN-OLD-FEEL.md, step 6).
/// The page names the connection, never a machine or a path: the server reads the connection for its machine and builds the path from the short list of <see cref="AgentPaths"/> (numeric window ids only). An Execute
/// service: the data is in JulOS.
/// </summary>
[ServiceEndpoint("POST", "/api/remote/agent", MaxBody = 1024)]
[NoTool("it acts on a machine of the person (TOOL-04)")]
public sealed class CallAgent(IJulOsLink link, ConnectionBook book, AgentDoor door) : Service<AgentCallBody, AgentAnswer>
{
    public override ServiceInfo Info => new(Op.Execute, RemotePermissions.Use);

    protected override Error? Validate(AgentCallBody input) => input.Check();

    protected override async ValueTask<Result<AgentAnswer>> Run(Call<AgentCallBody> c)
    {
        var access = await link.OpenAsync(c.UserId, c.Ct);
        if (!access.Ok) return access.Error!;
        var host = await book.HostIdAsync(access.Value, c.In.Connection, c.Ct);       // no list of machines: this runs on every poll
        if (!host.Ok) return host.Error!;
        return await door.CallAsync(access.Value, host.Value, c.In, c.Ct);
    }
}

using Base.Core;
using Base.Service;
using Remote.Connections;
using Remote.Integrations.JulOs;

namespace Remote.Sessions;

/// <summary>How busy the machine of an open session is: processor, memory and every disk with its size (<see cref="LoadReader"/>). The page asks every few seconds while it is seen. It only reads.</summary>
[ServiceEndpoint("POST", "/api/remote/load", MaxBody = 1024)]
[NoTool("the state of a machine of the person; the hub's own tools say it (TOOL-04)")]
public sealed class ReadLoad(IJulOsLink link, LoadReader reader) : Service<LoadQuery, MachineLoad>
{
    public override ServiceInfo Info => new(Op.Execute, RemotePermissions.Use);

    protected override Error? Validate(LoadQuery input)
    {
        var v = new Validator();
        if (input.Connection == Guid.Empty) v.Fail("connection", Validator.Required);
        return v.Error;
    }

    protected override async ValueTask<Result<MachineLoad>> Run(Call<LoadQuery> c)
    {
        var access = await link.OpenAsync(c.UserId, c.Ct);
        return access.Ok ? await reader.ReadAsync(access.Value, c.UserId, c.In.Connection, c.Ct) : access.Error!;
    }
}

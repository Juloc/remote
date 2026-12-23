using System.Text.Json;
using System.Text.Json.Nodes;
using Base.Core;
using Remote.Connections;
using Remote.Integrations.JulOs;

namespace Remote.Sessions;

/// <summary>
/// Cleans the window list an agent reports before it goes to the browser (the agent is not the server): every id is put into a path by the page, so only windows whose "id" is a number of at most 12 digits stay;
/// an id such as <c>../../logout?</c> would make a click call another route. Not a JSON object with a "windows" array: unchanged. Moved from JulOS 0.37 (<c>WindowList.Sanitize</c>).
/// </summary>
public static class WindowList
{
    public static JsonNode? Sanitize(JsonNode? root)
    {
        if (root is not JsonObject o || o["windows"] is not JsonArray windows) return root;
        for (var i = windows.Count - 1; i >= 0; i--)
            if (!ValidId(windows[i])) windows.RemoveAt(i);
        return o;
    }

    private static bool ValidId(JsonNode? window) =>
        window is JsonObject w && w["id"] is JsonValue v && v.TryGetValue<long>(out var n) && n is >= 0 and <= 999_999_999_999;
}

/// <summary>
/// Cuts the agent's <c>/v1/host/sysinfo</c> answer down to a <see cref="MachineLoad"/>, so host names, addresses and network data never reach the browser: the processor is load[0] / cpuCount (the mean of the last minute), the memory
/// total and available, every disk with its mount, size and percent. What the answer lacks is left out.
/// </summary>
public static class SysInfo
{
    public static MachineLoad Read(JsonNode? root)
    {
        if (root is not JsonObject r) return MachineLoad.None;
        int? cores = Num(r["cpuCount"]) is { } n and > 0 and < 10_000 ? (int)n : null;
        int? cpu = cores is { } c && r["load"] is JsonArray { Count: > 0 } load && Num(load[0]) is { } l and >= 0 ? MachineLoad.Percent(l, c) : null;
        LoadSize? ram = null;
        if (r["memory"] is JsonObject m && Num(m["totalBytes"]) is { } total and > 0 && Num(m["availableBytes"]) is { } free and >= 0)
        {
            var used = Math.Max(0, total - free);
            ram = new LoadSize("", (long)used, (long)total, MachineLoad.Percent(used, total));
        }
        var disks = new List<LoadSize>();
        if (r["disks"] is JsonArray list)
            foreach (var d in list.OfType<JsonObject>())
                if (d["mount"] is JsonValue mv && mv.TryGetValue<string>(out var mount) && Num(d["totalBytes"]) is { } size and > 0 && Num(d["usedBytes"]) is { } full and >= 0)
                    disks.Add(new LoadSize(MachineLoad.Clean(mount), (long)full, (long)size, Num(d["percent"]) is { } p ? MachineLoad.Percent(p, 100) : MachineLoad.Percent(full, size)));
        return MachineLoad.Of(cpu, cores, mean: true, ram, disks);
    }

    private static double? Num(JsonNode? n) => n is JsonValue v && v.TryGetValue<double>(out var d) && double.IsFinite(d) && Math.Abs(d) < 1e18 ? d : null;
}

/// <summary>
/// Asks the agent of the machine of a connection (JulOS forwards the request, AGENT-DOOR.md). A connection without a machine, a machine without an agent and an agent that is not connected are not errors: the answer says
/// <c>Available = false</c> and the page hides its window bar. Anything else JulOS or the agent does wrong is an error with a code that has a text.
/// </summary>
public sealed class AgentDoor(IJulOsDoors doors)
{
    public async ValueTask<Result<AgentAnswer>> CallAsync(JulOsAccess access, Guid? hostId, AgentCallBody body, CancellationToken ct)
    {
        var request = AgentPaths.Build(body);
        if (request is null) return Error.Invalid("agent.request", "The request is not one the agent door knows.");
        if (hostId is not { } host || !access.Has(JulOsLink.Agent)) return new AgentAnswer(false);
        var reply = await doors.RequestAgentAsync(access, host, request, ct);
        if (reply.Failure is DoorFailure.NoAgent or DoorFailure.AgentOffline) return new AgentAnswer(false);
        if (!reply.Ok) return DoorErrors.Of(reply);
        var answer = reply.Value!;
        if (answer.Status is < 200 or >= 300) return new Error(ErrorKind.BadGateway, "agent.refused", "The agent refused the request.");
        var json = (body.Op == "windows" ? WindowList.Sanitize(answer.Body) : answer.Body)?.ToJsonString();
        return new AgentAnswer(true, json);
    }

    /// <summary>The load the agent of a machine tells; none without an agent, an error when JulOS or the agent failed.</summary>
    public async ValueTask<Result<MachineLoad>> LoadAsync(JulOsAccess access, Guid? hostId, CancellationToken ct)
    {
        if (hostId is not { } host || !access.Has(JulOsLink.Agent)) return MachineLoad.None;
        var reply = await doors.RequestAgentAsync(access, host, AgentPaths.Load, ct);
        if (reply.Failure is DoorFailure.NoAgent or DoorFailure.AgentOffline) return MachineLoad.None;
        if (!reply.Ok) return DoorErrors.Of(reply);
        return reply.Value!.Status is >= 200 and < 300 ? SysInfo.Read(reply.Value.Body) : MachineLoad.None;          // an agent that cannot tell it (not Linux)
    }
}

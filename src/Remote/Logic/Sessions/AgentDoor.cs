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
/// Cuts the agent's <c>/v1/host/sysinfo</c> answer down to <c>{cpu, ram, disk}</c> whole percentages (0 to 100), so host names, addresses and network data never reach the browser (docs/PLAN-SESSION-UI.md, Info).
/// cpu = load[0] / cpuCount, ram = (total - available) / total, disk = the "/" disk or else the fullest; a number the answer lacks is left out.
/// </summary>
public static class SysInfo
{
    public static JsonObject Reduce(JsonNode? root)
    {
        var o = new JsonObject();
        if (root is not JsonObject r) return o;
        if (r["load"] is JsonArray { Count: > 0 } load && Num(load[0]) is { } l && Num(r["cpuCount"]) is { } n && n > 0) o["cpu"] = Pct(l / n * 100);
        if (r["memory"] is JsonObject m && Num(m["totalBytes"]) is { } t && t > 0 && Num(m["availableBytes"]) is { } a) o["ram"] = Pct((t - a) / t * 100);
        if (r["disks"] is JsonArray disks)
        {
            double? root0 = null, max = null;
            foreach (var d in disks.OfType<JsonObject>())
            {
                if (Num(d["percent"]) is not { } p) continue;
                max = Math.Max(max ?? 0, p);
                if (d["mount"] is JsonValue mv && mv.TryGetValue<string>(out var mount) && mount == "/") root0 = p;
            }
            if ((root0 ?? max) is { } v) o["disk"] = Pct(v);
        }
        return o;
    }

    private static double? Num(JsonNode? n) => n is JsonValue v && v.TryGetValue<double>(out var d) && double.IsFinite(d) ? d : null;
    private static int Pct(double v) => (int)Math.Clamp(Math.Round(v), 0, 100);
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
        var json = (body.Op switch { "windows" => WindowList.Sanitize(answer.Body), "sysinfo" => SysInfo.Reduce(answer.Body), _ => answer.Body })?.ToJsonString();
        return new AgentAnswer(true, json);
    }
}

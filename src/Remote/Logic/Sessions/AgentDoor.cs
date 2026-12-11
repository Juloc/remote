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
}

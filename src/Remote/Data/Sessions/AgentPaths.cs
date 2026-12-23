using System.Text.Json.Nodes;
using Remote.Integrations.JulOs;

namespace Remote.Sessions;

/// <summary>
/// The paths a page may ask of the agent of a machine, and nothing else (moved from JulOS 0.37, <c>AgentEndpoints.cs</c>): <c>/v1/health</c>, <c>/v1/windows</c>, <c>/v1/windows/{id}/{activate|minimize|close}</c>, <c>/v1/apps</c>,
/// <c>/v1/apps/launch</c> and <c>/v1/mode</c>. The machine load is <see cref="Load"/>. A window id is a number of at most 12 digits (the page puts nothing else into a path), a program id has at most 200 characters, a mode is "apps" or "desktop".
/// </summary>
public static class AgentPaths
{
    public static readonly IReadOnlySet<string> Ops = new HashSet<string>(StringComparer.Ordinal) { "health", "windows", "apps", "activate", "minimize", "close", "launch", "mode" };

    /// <summary>The load of the machine; asked by the server itself (<c>LoadReader</c>), never by the name of an operation.</summary>
    internal static readonly AgentRequest Load = new("GET", "/v1/host/sysinfo", null, 10);

    /// <summary>The request for the agent, or null when the body asks for something that is not on the list.</summary>
    public static AgentRequest? Build(AgentCallBody b)
    {
        switch (b.Op)
        {
            case "health": return new AgentRequest("GET", "/v1/health", null, 10);
            case "windows": return new AgentRequest("GET", "/v1/windows", null, 10);
            case "apps": return new AgentRequest("GET", "/v1/apps", null, 20);
            case "activate" or "minimize" or "close":
                if (!ValidWindowId(b.Id)) return null;
                var body = b.Op == "activate" ? new JsonObject { ["maximize"] = b.Maximize == true ? true : null } : new JsonObject();
                return new AgentRequest("POST", $"/v1/windows/{b.Id}/{b.Op}", body, 10);
            case "launch":
                return string.IsNullOrEmpty(b.App) || b.App.Length > 200 || b.App.Any(char.IsControl) ? null : new AgentRequest("POST", "/v1/apps/launch", new JsonObject { ["id"] = b.App }, 20);
            case "mode":
                return b.Mode is "apps" or "desktop" ? new AgentRequest("POST", "/v1/mode", new JsonObject { ["mode"] = b.Mode }, 20) : null;
            default: return null;
        }
    }

    /// <summary>1 to 12 ASCII digits.</summary>
    public static bool ValidWindowId(string? id) => id is { Length: >= 1 and <= 12 } && id.All(char.IsAsciiDigit);
}

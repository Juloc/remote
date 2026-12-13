using System.Globalization;
using System.Net;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace Remote.Integrations.JulOs;

/// <summary>
/// The client of the doors of JulOS (docs/VAULT.md, HOSTS-DOOR.md, AGENT-DOOR.md). Every call carries <c>Authorization: Bearer &lt;connect key&gt;</c> and <c>X-JulOS-Person: &lt;sub&gt;</c>; the key and the values of the vault never go to a log or an error text.
/// A call has a time limit, and an answer is read only up to a limit (a server that sends more is an error, not memory). What JulOS answers is mapped to a <see cref="DoorFailure"/>; nothing is thrown for it.
/// </summary>
public sealed partial class JulOsClient(IHttpClientFactory factory) : IJulOsDoors
{
    public const string ClientName = "julos";

    /// <summary>A vault value is at most 64 KiB; the list of 500 entries and the answer of an agent (600 kB) have their own limits.</summary>
    public const int MaxVaultBytes = 64 * 1024 + 4096, MaxListBytes = 256 * 1024, MaxAgentBytes = 1024 * 1024;

    public static readonly TimeSpan Timeout = TimeSpan.FromSeconds(10);

    [GeneratedRegex(@"^[a-z0-9][a-z0-9._-]{0,99}$")]
    private static partial Regex KeyPattern();

    private static string Path(string key) => "/api/vault/v1/entries/" + key;

    public static bool KeyOk(string key) => KeyPattern().IsMatch(key);

    public async Task<DoorResult<IReadOnlyList<VaultEntryInfo>>> ListEntriesAsync(JulOsAccess access, CancellationToken ct)
    {
        var (failure, node) = await SendAsync(access, HttpMethod.Get, "/api/vault/v1/entries", null, null, MaxListBytes, Timeout, ct);
        if (failure is { } f) return DoorResult<IReadOnlyList<VaultEntryInfo>>.Fail(f.Failure, f.Code, f.Version);
        if (node is not JsonObject root || root["entries"] is not JsonArray array) return DoorResult<IReadOnlyList<VaultEntryInfo>>.Fail(DoorFailure.BadExchange, "bad_answer");
        var list = new List<VaultEntryInfo>();
        foreach (var e in array)
            if (e is JsonObject o && Text(o["key"]) is { } key && Long(o["version"]) is { } version)
                list.Add(new VaultEntryInfo(key, version, (int)(Long(o["size"]) ?? 0), Date(o["updated"]) ?? default));
        return list;
    }

    public async Task<DoorResult<VaultDocument>> GetEntryAsync(JulOsAccess access, string key, CancellationToken ct)
    {
        if (!KeyOk(key)) return DoorResult<VaultDocument>.Fail(DoorFailure.BadExchange, "bad_key");
        var (failure, node) = await SendAsync(access, HttpMethod.Get, Path(key), null, null, MaxVaultBytes, Timeout, ct);
        if (failure is { } f) return DoorResult<VaultDocument>.Fail(f.Failure, f.Code, f.Version);
        if (node is not JsonObject doc || Long(doc["version"]) is not { } version) return DoorResult<VaultDocument>.Fail(DoorFailure.BadExchange, "bad_answer");
        return new VaultDocument(key, version, Date(doc["updated"]) ?? default, doc["value"]?.DeepClone());
    }

    public async Task<DoorResult<long>> PutEntryAsync(JulOsAccess access, string key, JsonNode value, long version, CancellationToken ct)
    {
        if (!KeyOk(key) || version < 0) return DoorResult<long>.Fail(DoorFailure.BadExchange, "bad_key");
        var body = value.ToJsonString();
        if (Encoding.UTF8.GetByteCount(body) > 64 * 1024) return DoorResult<long>.Fail(DoorFailure.TooLarge, "too_large");
        var (failure, node) = await SendAsync(access, HttpMethod.Put, Path(key), body, version, MaxListBytes, Timeout, ct);
        if (failure is { } f) return DoorResult<long>.Fail(f.Failure, f.Code, f.Version);
        return node is JsonObject put && Long(put["version"]) is { } v ? v : DoorResult<long>.Fail(DoorFailure.BadExchange, "bad_answer");
    }

    public async Task<DoorResult<bool>> DeleteEntryAsync(JulOsAccess access, string key, long version, CancellationToken ct)
    {
        if (!KeyOk(key) || version < 0) return DoorResult<bool>.Fail(DoorFailure.BadExchange, "bad_key");
        var (failure, _) = await SendAsync(access, HttpMethod.Delete, Path(key), null, version, MaxListBytes, Timeout, ct);
        return failure is { } f ? DoorResult<bool>.Fail(f.Failure, f.Code, f.Version) : true;
    }

    public async Task<DoorResult<IReadOnlyList<HostRow>>> ListHostsAsync(JulOsAccess access, CancellationToken ct)
    {
        var (failure, node) = await SendAsync(access, HttpMethod.Get, "/api/hosts/v1", null, null, MaxListBytes, Timeout, ct);
        if (failure is { } f) return DoorResult<IReadOnlyList<HostRow>>.Fail(f.Failure, f.Code, f.Version);
        if (node is not JsonObject root || root["hosts"] is not JsonArray array) return DoorResult<IReadOnlyList<HostRow>>.Fail(DoorFailure.BadExchange, "bad_answer");
        var list = new List<HostRow>();
        foreach (var h in array)
        {
            if (h is not JsonObject host || !Guid.TryParse(Text(host["id"]), out var id)) continue;
            HostAgent? agent = null;
            if (host["agent"] is JsonObject a)
                agent = new HostAgent(a["online"] is JsonValue on && on.TryGetValue<bool>(out var online) && online, Text(a["version"]), Text(a["platform"]), Text(a["kind"]),
                    a["caps"] is JsonArray caps ? [.. caps.Select(Text).OfType<string>()] : [], Date(a["lastSeen"]));
            list.Add(new HostRow(id, Text(host["name"]) ?? "", Text(host["hostname"]), Text(host["os"]), agent));
        }
        return list;
    }

    public async Task<DoorResult<AgentReply>> RequestAgentAsync(JulOsAccess access, Guid hostId, AgentRequest request, CancellationToken ct)
    {
        var seconds = Math.Clamp(request.TimeoutSeconds, 1, 120);
        var body = new JsonObject { ["method"] = request.Method, ["path"] = request.Path, ["timeout"] = seconds };
        if (request.Body is not null) body["body"] = request.Body.DeepClone();
        // the agent may take its whole time: the limit of the call is that time and a little more, so JulOS answers (agent_timeout) before this client gives up
        var (failure, node) = await SendAsync(access, HttpMethod.Post, $"/api/agent/v1/hosts/{hostId:D}/request", body.ToJsonString(), null, MaxAgentBytes, TimeSpan.FromSeconds(seconds + 5), ct);
        if (failure is { } f) return DoorResult<AgentReply>.Fail(f.Failure, f.Code, f.Version);
        return node is JsonObject reply && Long(reply["status"]) is { } status ? new AgentReply((int)status, reply["body"]?.DeepClone()) : DoorResult<AgentReply>.Fail(DoorFailure.BadExchange, "bad_answer");
    }

    internal readonly record struct Failed(DoorFailure Failure, string? Code, long? Version);

    /// <summary>One call: the failure (null when it worked) and the answer's JSON. Never throws for the network, a status or a body; a cancellation of the caller is rethrown.</summary>
    private async Task<(Failed? Failure, JsonNode? Body)> SendAsync(JulOsAccess access, HttpMethod method, string path, string? json, long? ifMatch, int maxBytes, TimeSpan timeout, CancellationToken ct)
    {
        if (!Uri.TryCreate(access.BaseUrl.TrimEnd('/') + path, UriKind.Absolute, out var uri) || !TransportOk(uri) || !HeaderValueOk(access.Key) || !HeaderValueOk(access.Sub))
            return (new Failed(DoorFailure.BadExchange, "bad_request", null), null);
        using var request = new HttpRequestMessage(method, uri);
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", access.Key);
        request.Headers.TryAddWithoutValidation("X-JulOS-Person", access.Sub);
        if (ifMatch is { } version) request.Headers.TryAddWithoutValidation("If-Match", version.ToString(CultureInfo.InvariantCulture));
        if (json is not null) request.Content = new StringContent(json, Encoding.UTF8, "application/json");
        using var limit = CancellationTokenSource.CreateLinkedTokenSource(ct);
        limit.CancelAfter(timeout);
        try
        {
            using var response = await factory.CreateClient(ClientName).SendAsync(request, HttpCompletionOption.ResponseHeadersRead, limit.Token);
            var text = await ReadBoundedAsync(response.Content, maxBytes, limit.Token);
            if (text is null) return (new Failed(DoorFailure.BadExchange, "too_large_answer", null), null);
            JsonNode? node = null;
            if (text.Length > 0)
            {
                try { node = JsonNode.Parse(text); }
                catch (JsonException) { if (response.IsSuccessStatusCode) return (new Failed(DoorFailure.BadExchange, "bad_answer", null), null); }
            }
            return response.IsSuccessStatusCode ? (null, node) : (Map(response.StatusCode, node), null);
        }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested) { return (new Failed(DoorFailure.Unavailable, "timeout", null), null); }
        catch (HttpRequestException) { return (new Failed(DoorFailure.Unavailable, "unreachable", null), null); }
    }

    /// <summary>The body as text, or null when it is longer than <paramref name="max"/> bytes (read piece by piece, so a long or endless answer is never held).</summary>
    internal static async Task<string?> ReadBoundedAsync(HttpContent content, int max, CancellationToken ct)
    {
        if (content.Headers.ContentLength is > 0 and var declared && declared > max) return null;
        await using var stream = await content.ReadAsStreamAsync(ct);
        using var memory = new MemoryStream();
        var buffer = new byte[8192];
        int n;
        while ((n = await stream.ReadAsync(buffer, ct)) > 0)
        {
            if (memory.Length + n > max) return null;
            memory.Write(buffer, 0, n);
        }
        return Encoding.UTF8.GetString(memory.GetBuffer(), 0, (int)memory.Length);
    }

    /// <summary>What a status and a code of JulOS mean here. The message JulOS sends is never passed on.</summary>
    internal static Failed Map(HttpStatusCode status, JsonNode? body)
    {
        var root = body as JsonObject;
        var error = root?["error"] as JsonObject;
        var code = Text(error?["code"]);
        long? current = Long(root?["version"]) ?? Long(error?["version"]);
        var failure = ((int)status, code) switch
        {
            (401, _) => DoorFailure.Denied,
            (404, "unknown_person") => DoorFailure.UnknownPerson,
            (404, _) => DoorFailure.NotFound,
            (409, "conflict") => DoorFailure.Conflict,
            (409, "full") => DoorFailure.Full,
            (409, "no_agent") => DoorFailure.NoAgent,
            (409, "agent_offline") => DoorFailure.AgentOffline,
            (413, _) => DoorFailure.TooLarge,
            (429, _) => DoorFailure.Busy,
            (504, _) => DoorFailure.AgentTimeout,
            (>= 500, _) => DoorFailure.Unavailable,
            _ => DoorFailure.BadExchange,
        };
        return new Failed(failure, code is { Length: <= 40 } c && CodeText().IsMatch(c) ? c : null, current);
    }

    [GeneratedRegex(@"^[a-z0-9_.-]+$")]
    private static partial Regex CodeText();

    /// <summary>The key travels in a header, so JulOS is reached over HTTPS; plain HTTP only to this machine (a test stack on localhost).</summary>
    internal static bool TransportOk(Uri uri) => uri.Scheme == Uri.UriSchemeHttps || (uri.Scheme == Uri.UriSchemeHttp && uri.IsLoopback);

    /// <summary>A header value of ours: printable ASCII only, so nothing can add a line to the request.</summary>
    internal static bool HeaderValueOk(string value) => value.Length is > 0 and <= 512 && value.All(c => c is >= ' ' and <= '~');

    private static string? Text(JsonNode? n) => n is JsonValue v && v.TryGetValue<string>(out var s) ? s : null;

    private static long? Long(JsonNode? n) => n is JsonValue v && v.TryGetValue<long>(out var l) ? l : null;

    private static DateTimeOffset? Date(JsonNode? n) => Text(n) is { } s && DateTimeOffset.TryParse(s, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out var d) ? d : null;
}

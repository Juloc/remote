using System.Net;
using System.Text;
using System.Text.Json.Nodes;
using Remote.Integrations.JulOs;

namespace Remote.Tests.Connections;

public class JulOsClientTests
{
    private sealed class Handler(Func<HttpRequestMessage, HttpResponseMessage> answer) : HttpMessageHandler
    {
        public List<(HttpMethod Method, string Url, string? Auth, string? Person, string? IfMatch, string? Body)> Seen { get; } = [];

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            Seen.Add((request.Method, request.RequestUri!.ToString(), request.Headers.Authorization?.ToString(), request.Headers.GetValues("X-JulOS-Person").Single(),
                request.Headers.TryGetValues("If-Match", out var m) ? m.Single() : null, request.Content is null ? null : await request.Content.ReadAsStringAsync(ct)));
            return answer(request);
        }
    }

    private sealed class Factory(HttpMessageHandler handler) : IHttpClientFactory
    {
        public HttpClient CreateClient(string name) => new(handler, disposeHandler: false);
    }

    private static HttpResponseMessage Json(HttpStatusCode status, string json) => new(status) { Content = new StringContent(json, Encoding.UTF8, "application/json") };

    private static (JulOsClient Client, Handler Handler) Make(Func<HttpRequestMessage, HttpResponseMessage> answer)
    {
        var handler = new Handler(answer);
        return (new JulOsClient(new Factory(handler)), handler);
    }

    [Fact]
    public async Task A_call_carries_the_key_the_person_and_the_version_and_reads_the_entry()
    {
        var (client, handler) = Make(_ => Json(HttpStatusCode.OK, """{"key":"conn.x","version":3,"updated":"2026-12-07T10:00:00Z","value":{"v":1}}"""));
        var got = await client.GetEntryAsync(FakeDoors.Access, "conn.x", default);
        Assert.Equal((3L, 1), (got.Value!.Version, got.Value.Value!["v"]!.GetValue<int>()));
        var put = await client.PutEntryAsync(FakeDoors.Access, "conn.x", new JsonObject { ["v"] = 1 }, 3, default);
        var seen = handler.Seen;
        Assert.Equal("https://julos.example.com/api/vault/v1/entries/conn.x", seen[0].Url);
        Assert.Equal(("Bearer jos_made-up-key", "00000000-0000-4000-8000-000000000001", null), (seen[0].Auth, seen[0].Person, seen[0].IfMatch));
        Assert.Equal((HttpMethod.Put, "3", """{"v":1}"""), (seen[1].Method, seen[1].IfMatch, seen[1].Body));
        Assert.Equal(3L, put.Value);
    }

    [Theory]
    [InlineData(401, "", DoorFailure.Denied)]
    [InlineData(404, "unknown_person", DoorFailure.UnknownPerson)]
    [InlineData(404, "not_found", DoorFailure.NotFound)]
    [InlineData(409, "conflict", DoorFailure.Conflict)]
    [InlineData(409, "full", DoorFailure.Full)]
    [InlineData(409, "no_agent", DoorFailure.NoAgent)]
    [InlineData(409, "agent_offline", DoorFailure.AgentOffline)]
    [InlineData(413, "too_large", DoorFailure.TooLarge)]
    [InlineData(429, "busy", DoorFailure.Busy)]
    [InlineData(504, "agent_timeout", DoorFailure.AgentTimeout)]
    [InlineData(503, "", DoorFailure.Unavailable)]
    [InlineData(400, "bad_json", DoorFailure.BadExchange)]
    public async Task The_error_codes_of_JulOS_are_mapped_and_a_conflict_carries_the_current_version(int status, string code, DoorFailure expected)
    {
        var (client, _) = Make(_ => Json((HttpStatusCode)status, $$"""{"error":{"code":"{{code}}","message":"text of JulOS"},"version":7}"""));
        var result = await client.DeleteEntryAsync(FakeDoors.Access, "conn.x", 2, default);
        Assert.Equal(expected, result.Failure);
        if (expected == DoorFailure.Conflict) Assert.Equal(7, result.CurrentVersion);
    }

    [Fact]
    public async Task The_list_of_hosts_is_read_with_and_without_an_agent()
    {
        var (client, _) = Make(_ => Json(HttpStatusCode.OK, """
            {"hosts":[{"id":"00000000-0000-7000-8000-0000000000b1","name":"Server","hostname":"server.example.com","os":"Debian 13","agent":{"online":true,"version":"0.7.1","platform":"linux","kind":"server","caps":["desktop","host"],"lastSeen":"2026-12-07T10:00:00Z"}},
                      {"id":"00000000-0000-7000-8000-0000000000b3","name":"Spare","hostname":null,"os":null,"agent":null}]}
            """));
        var hosts = (await client.ListHostsAsync(FakeDoors.Access, default)).Value!;
        Assert.Equal(("Server", true, 2), (hosts[0].Name, hosts[0].Agent!.Online, hosts[0].Agent!.Caps.Count));
        Assert.Equal((null, null), (hosts[1].Hostname, hosts[1].Agent));
    }

    [Fact]
    public async Task The_agent_request_sends_what_the_door_wants_and_reads_the_status_inside()
    {
        var (client, handler) = Make(_ => Json(HttpStatusCode.OK, """{"status":403,"body":{"error":"no"}}"""));
        var reply = await client.RequestAgentAsync(FakeDoors.Access, Guid.Parse("00000000-0000-7000-8000-0000000000b1"), new AgentRequest("GET", "/v1/host/sysinfo", null, 500), default);
        Assert.Equal(403, reply.Value!.Status);
        Assert.EndsWith("/api/agent/v1/hosts/00000000-0000-7000-8000-0000000000b1/request", handler.Seen[0].Url);
        Assert.Equal("""{"method":"GET","path":"/v1/host/sysinfo","timeout":120}""", handler.Seen[0].Body);
    }

    [Fact]
    public async Task An_answer_over_the_limit_a_broken_answer_and_an_unreachable_server_are_failures_not_exceptions()
    {
        var (big, _) = Make(_ => Json(HttpStatusCode.OK, "{\"entries\":[],\"pad\":\"" + new string('x', JulOsClient.MaxListBytes) + "\"}"));
        Assert.Equal(DoorFailure.BadExchange, (await big.ListEntriesAsync(FakeDoors.Access, default)).Failure);
        var (broken, _) = Make(_ => Json(HttpStatusCode.OK, "not json"));
        Assert.Equal(DoorFailure.BadExchange, (await broken.ListHostsAsync(FakeDoors.Access, default)).Failure);
        var (down, _) = Make(_ => throw new HttpRequestException("refused"));
        Assert.Equal(DoorFailure.Unavailable, (await down.ListHostsAsync(FakeDoors.Access, default)).Failure);
    }

    [Fact]
    public async Task A_key_that_could_add_a_header_line_or_a_path_is_never_sent()
    {
        var (client, handler) = Make(_ => Json(HttpStatusCode.OK, "{}"));
        Assert.Equal(DoorFailure.BadExchange, (await client.GetEntryAsync(FakeDoors.Access, "conn.x/../y", default)).Failure);
        Assert.Equal(DoorFailure.BadExchange, (await client.GetEntryAsync(FakeDoors.Access, "UPPER", default)).Failure);
        Assert.Equal(DoorFailure.BadExchange, (await client.ListHostsAsync(FakeDoors.Access with { Sub = "a\r\nX-Evil: 1" }, default)).Failure);
        Assert.Empty(handler.Seen);
    }

    [Fact]
    public async Task A_value_over_64_KiB_is_not_sent()
    {
        var (client, handler) = Make(_ => Json(HttpStatusCode.OK, "{}"));
        var result = await client.PutEntryAsync(FakeDoors.Access, "conn.x", new JsonObject { ["notes"] = new string('x', 70_000) }, 0, default);
        Assert.Equal(DoorFailure.TooLarge, result.Failure);
        Assert.Empty(handler.Seen);
    }

    [Theory]
    [InlineData("""[1]""")]
    [InlineData("""["x"]""")]
    [InlineData("""5""")]
    public async Task An_answer_that_is_not_an_object_is_a_bad_answer_and_never_throws(string answer)
    {
        var (client, _) = Make(_ => Json(HttpStatusCode.OK, answer));
        var id = Guid.NewGuid();
        Assert.Equal("bad_answer", (await client.ListEntriesAsync(FakeDoors.Access, default)).Code);
        Assert.Equal("bad_answer", (await client.GetEntryAsync(FakeDoors.Access, "conn.x", default)).Code);
        Assert.Equal("bad_answer", (await client.PutEntryAsync(FakeDoors.Access, "conn.x", new JsonObject(), 1, default)).Code);
        Assert.Equal("bad_answer", (await client.ListHostsAsync(FakeDoors.Access, default)).Code);
        Assert.Equal("bad_answer", (await client.RequestAgentAsync(FakeDoors.Access, id, new AgentRequest("GET", "/x", null), default)).Code);
    }

    [Fact]
    public async Task A_list_item_of_the_wrong_shape_is_skipped_and_a_failure_body_that_is_an_array_is_mapped()
    {
        var (client, _) = Make(_ => Json(HttpStatusCode.OK, """{"entries":[{"key":5,"version":1},"x",null,{"key":"conn.ok","version":2}]}"""));
        var entries = await client.ListEntriesAsync(FakeDoors.Access, default);
        Assert.Equal(new[] { "conn.ok" }, entries.Value!.Select(e => e.Key));

        var id = Guid.NewGuid();
        (client, _) = Make(_ => Json(HttpStatusCode.OK, $$"""{"hosts":[1,"x",{"id":5},{"id":"{{id}}","name":7,"agent":"x"}]}"""));
        var hosts = await client.ListHostsAsync(FakeDoors.Access, default);
        Assert.Equal(new[] { id }, hosts.Value!.Select(h => h.Id));

        (client, _) = Make(_ => Json(HttpStatusCode.Conflict, """[1]"""));
        Assert.Equal(DoorFailure.BadExchange, (await client.DeleteEntryAsync(FakeDoors.Access, "conn.x", 2, default)).Failure);
        (client, _) = Make(_ => Json(HttpStatusCode.Conflict, """{"error":"x","version":"y"}"""));
        Assert.Equal(DoorFailure.BadExchange, (await client.DeleteEntryAsync(FakeDoors.Access, "conn.x", 2, default)).Failure);
    }
}

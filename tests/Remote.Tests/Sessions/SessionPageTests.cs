using System.Net;
using System.Text;
using Base.Accounts;
using Base.Core;
using Base.Service;
using Microsoft.Extensions.DependencyInjection;
using Remote.Connections;
using Remote.Integrations.JulOs;
using Remote.Tests.Connections;

namespace Remote.Tests.Sessions;

/// <summary>
/// The pages and the doors of a session against the app in memory, with JulOS in memory (<see cref="FakeDoors"/>). Needs the test database (BASE_TEST_DB). What is checked: the session page without script is the
/// base's notice and the way back, the page holds no secret and no address, the ticket answer holds none either, and the three raw doors refuse what has no session or no ticket.
/// </summary>
public sealed class SessionPageTests
{
    private sealed class FakeLink : IJulOsLink
    {
        public ValueTask<Result<JulOsAccess>> OpenAsync(Guid userId, CancellationToken ct) => ValueTask.FromResult<Result<JulOsAccess>>(FakeDoors.Access);
    }

    private const string Password = "made-up-secret-pw", Address = "192.0.2.77";

    private static Task<AppKit> Start(FakeDoors doors) => AppKit.StartAsync(configure: b =>
    {
        b.Services.AddSingleton<IJulOsDoors>(doors);
        b.Services.AddSingleton<IJulOsLink>(new FakeLink());
    });

    private static async Task<Guid> Add(AppKit kit, string kind, bool ask = false)
    {
        var saved = await kit.App.Services.GetRequiredService<ConnectionBook>().SaveAsync(FakeDoors.Access, new ConnectionInput(null, 0, "Office PC", kind, Address: Address, User: "alice", Password: ask ? null : Password, AskEachTime: ask), default);
        return saved.Value.Id;
    }

    private static async Task<string> Body(HttpResponseMessage r) => await r.Content.ReadAsStringAsync();

    [Fact]
    public async Task The_session_page_without_script_is_the_notice_and_the_way_back_and_holds_no_secret()
    {
        await using var kit = await Start(new FakeDoors());
        var person = await kit.AddPersonAsync("Test Member", "member");
        var id = await Add(kit, "rdp");
        var response = await kit.Client.SendAsync(kit.Get($"/session/{id}", person.Token));
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal("remote", response.Headers.GetValues("X-Base-Workspace").Single());
        var html = await Body(response);
        Assert.Contains("class=\"workspace\"", html);
        Assert.Contains("href=\"/connections\"", html);
        Assert.Contains($"data-id=\"{id}\"", html);
        Assert.Contains("data-layout=\"de\"", html);
        // the microphone may be asked for by the session and by the page of the tabs, which frames it (a frame may only what the page around it may); the rest stays forbidden
        Assert.Equal("camera=(), microphone=(self), geolocation=(), payment=(), usb=()", response.Headers.GetValues("Permissions-Policy").Single());
        var tabs = await kit.Client.SendAsync(kit.Get("/sessions", person.Token));
        Assert.Contains("microphone=(self)", tabs.Headers.GetValues("Permissions-Policy").Single());
        Assert.Contains("data-icons=", html);                  // the session script draws its icons from the base's sprite
        Assert.DoesNotContain(Password, html);
        Assert.Contains($"data-person=\"{person.Id}\"", html);          // the clipboard history is named after the person (decision 39)
        Assert.DoesNotContain(Address, html);
        Assert.DoesNotContain("<script>", html);             // no inline script (SEC-02): the module is linked by its address
    }

    [Theory]
    [InlineData("iframe", "same-origin", true)]
    [InlineData("iframe", "cross-site", false)]
    [InlineData("iframe", "same-site", false)]
    [InlineData("document", "same-origin", false)]
    [InlineData(null, null, false)]
    public async Task Only_our_own_page_of_tabs_may_frame_a_session_and_the_list(string? dest, string? site, bool allowed)
    {
        await using var kit = await Start(new FakeDoors());
        var person = await kit.AddPersonAsync("Test Member", "member");
        var id = await Add(kit, "rdp");
        async Task<HttpResponseMessage> Get(string path)
        {
            var request = kit.Get(path, person.Token);
            foreach (var name in new[] { "Sec-Fetch-Dest", "Sec-Fetch-Site" }) request.Headers.Remove(name);
            if (dest is not null) { request.Headers.Add("Sec-Fetch-Dest", dest); request.Headers.Add("Sec-Fetch-Site", site); }
            return await kit.Client.SendAsync(request);
        }

        foreach (var path in new[] { $"/session/{id}", "/connections" })
        {
            var r = await Get(path);
            var policy = r.Headers.GetValues("Content-Security-Policy").Single();
            Assert.Contains(allowed ? "frame-ancestors 'self'" : "frame-ancestors 'none'", policy);
            Assert.Equal(allowed ? "SAMEORIGIN" : "DENY", r.Headers.GetValues("X-Frame-Options").Single());
            Assert.DoesNotContain("frame-src 'self'", policy);
        }

        // the page of tabs frames us and nothing else, and nobody frames it; no other page may be framed
        var tabs = await Get("/sessions");
        var own = tabs.Headers.GetValues("Content-Security-Policy").Single();
        Assert.EndsWith("frame-src 'self'", own);
        Assert.Contains("frame-ancestors 'none'", own);
        Assert.Contains("frame-ancestors 'none'", (await Get("/settings")).Headers.GetValues("Content-Security-Policy").Single());
    }

    [Fact]
    public async Task The_switcher_of_a_session_gets_names_and_marks_only_and_the_page_says_what_its_mark_is_made_of()
    {
        await using var kit = await Start(new FakeDoors());
        var person = await kit.AddPersonAsync("Test Member", "member");
        var id = await Add(kit, "rdp");
        var response = await kit.Client.SendAsync(kit.Get("/api/remote/machines", person.Token));
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var body = await Body(response);
        Assert.Contains(id.ToString(), body);
        Assert.Contains("Office PC", body);
        foreach (var secret in new[] { Password, Address, "alice" }) Assert.DoesNotContain(secret, body);
        var html = await Body(await kit.Client.SendAsync(kit.Get($"/session/{id}", person.Token)));
        Assert.Contains("data-sign=\"monitor\"", html);
        Assert.Contains("data-quick=\"0\"", html);
        Assert.NotEqual(HttpStatusCode.OK, (await kit.Client.SendAsync(kit.Get("/api/remote/machines", null!))).StatusCode);
    }

    [Fact]
    public async Task A_terminal_connection_leads_to_the_terminal_page_and_the_other_way_round()
    {
        await using var kit = await Start(new FakeDoors());
        var person = await kit.AddPersonAsync("Test Member", "member");
        var ssh = await Add(kit, "ssh");
        var rdp = await Add(kit, "rdp");
        var toTerminal = await kit.Client.SendAsync(kit.Get($"/session/{ssh}", person.Token));
        Assert.Equal(HttpStatusCode.SeeOther, toTerminal.StatusCode);
        Assert.Equal($"/session/{ssh}/terminal", toTerminal.Headers.Location!.OriginalString);
        var terminal = await kit.Client.SendAsync(kit.Get($"/session/{ssh}/terminal", person.Token));
        Assert.Equal("terminal", terminal.Headers.GetValues("X-Base-Workspace").Single());
        var back = await kit.Client.SendAsync(kit.Get($"/session/{rdp}/terminal", person.Token));
        Assert.Equal($"/session/{rdp}", back.Headers.Location!.OriginalString);
    }

    [Fact]
    public async Task The_list_shows_the_connections_and_without_JulOS_it_is_a_list_of_its_own()
    {
        var doors = new FakeDoors();
        await using (var kit = await Start(doors))
        {
            var person = await kit.AddPersonAsync("Test Member", "member");
            await Add(kit, "vnc");
            var html = await Body(await kit.Client.SendAsync(kit.Get("/connections", person.Token)));
            Assert.Contains("Office PC", html);
            Assert.DoesNotContain(Password, html);
            var form = await Body(await kit.Client.SendAsync(kit.Get("/connections/new?kind=rdp", person.Token)));
            Assert.Contains("name=\"password\"", form);
        }
        await using var bare = await AppKit.StartAsync();
        var other = await bare.AddPersonAsync("Test Member", "member");
        var alone = await Body(await bare.Client.SendAsync(bare.Get("/connections", other.Token)));
        Assert.Contains("href=\"/connections/new\"", alone);              // Remote on its own (docs/DECISIONS.md 33): nothing asks for JulOS
        Assert.DoesNotContain("href=\"/settings/connect\"", alone);
    }

    [Fact]
    public async Task The_edit_form_never_shows_a_stored_secret()
    {
        await using var kit = await Start(new FakeDoors());
        var person = await kit.AddPersonAsync("Test Member", "member");
        var id = await Add(kit, "rdp");
        var html = await Body(await kit.Client.SendAsync(kit.Get($"/connections/{id}", person.Token)));
        Assert.DoesNotContain(Password, html);
        // the field is written with an empty value (the base's FormControl): never with one that holds anything
        Assert.DoesNotMatch("name=\"password\"[^>]*value=\"[^\"]", html);
    }

    [Fact]
    public async Task The_doors_refuse_a_request_without_a_session_and_a_socket_without_a_ticket()
    {
        await using var kit = await Start(new FakeDoors());
        var person = await kit.AddPersonAsync("Test Member", "member");
        foreach (var path in new[] { "/api/remote/screen?ticket=x", "/api/remote/ssh?ticket=x", "/api/remote/clip/x" })
        {
            var anonymous = await kit.Client.GetAsync(path);
            // refused before anything is read: 400 when the request is not a browser's own (no Sec-Fetch-Site), 401 without a session
            Assert.True(anonymous.StatusCode is HttpStatusCode.Unauthorized or HttpStatusCode.BadRequest, $"{path}: {anonymous.StatusCode}");
        }
        // with a session but no WebSocket upgrade (the test client makes none): refused, nothing opens
        var notSocket = await kit.Client.SendAsync(kit.Get("/api/remote/ssh?ticket=made-up", person.Token));
        Assert.True((int)notSocket.StatusCode is >= 400 and < 500);
        var gone = await kit.Client.SendAsync(kit.Get("/api/remote/clip/made-up", person.Token));
        Assert.True((int)gone.StatusCode is 404 or 403);
    }

    [Fact]
    public async Task The_ticket_answer_holds_no_secret_and_no_address()
    {
        await using var kit = await Start(new FakeDoors());
        var person = await kit.AddPersonAsync("Test Member", "member");
        var id = await Add(kit, "ssh");
        var request = kit.Get("/api/remote/ticket", person.Token);
        request.Method = HttpMethod.Post;
        request.Headers.Add("X-Base", "1");
        request.Headers.Add("Origin", "http://localhost");
        request.Content = new StringContent($"{{\"connection\":\"{id}\",\"cols\":80,\"rows\":24}}", Encoding.UTF8, "application/json");
        var response = await kit.Client.SendAsync(request);
        var body = await Body(response);
        Assert.True(response.StatusCode == HttpStatusCode.OK, body);
        Assert.Contains("\"ticket\"", body);
        Assert.DoesNotContain(Password, body);
        Assert.DoesNotContain(Address, body);
    }
}

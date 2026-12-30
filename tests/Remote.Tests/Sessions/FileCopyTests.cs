using System.Net;
using System.Text;
using System.Text.Json;
using Base.Accounts;
using Base.Data;
using Microsoft.Extensions.DependencyInjection;
using Remote.Connections;
using Remote.Integrations.JulOs;
using Remote.Integrations.Ssh;
using Remote.Sessions;

namespace Remote.Tests.Sessions;

/// <summary>
/// The doors that write to a computer (docs/DECISIONS.md 40) against the app in memory (BASE_TEST_DB), with computers in memory: who may, what arrives, what the history keeps, and what happens to a copy that stops.
/// </summary>
public sealed partial class FileCopyTests
{
    private const string Password = "made-up-secret-pw", A = "192.0.2.11", B = "192.0.2.12";

    private sealed class World(AppKit kit, FakeComputers computers) : IAsyncDisposable
    {
        public AppKit Kit => kit;
        public FakeDisk DiskA => computers.Disk(A);
        public FakeDisk DiskB => computers.Disk(B);
        public required Guid Person { get; init; }
        public required string Token { get; init; }
        public required Guid From { get; init; }
        public required Guid To { get; init; }

        public ValueTask DisposeAsync() => kit.DisposeAsync();

        public async Task<(HttpStatusCode Status, JsonElement Body)> Send(HttpMethod method, string url, object? body = null, string? token = null, Action<HttpRequestMessage>? change = null)
        {
            var request = kit.Get(url, token ?? Token);
            request.Method = method;
            if (method != HttpMethod.Get) { request.Headers.Add("X-Base", "1"); request.Headers.Add("Origin", "http://localhost"); }
            if (body is byte[] bytes) { request.Content = new ByteArrayContent(bytes); request.Content.Headers.ContentLength = bytes.Length; }
            else if (body is not null) request.Content = new StringContent(JsonSerializer.Serialize(body), Encoding.UTF8, "application/json");
            change?.Invoke(request);
            var response = await kit.Client.SendAsync(request);
            var text = await response.Content.ReadAsStringAsync();
            return (response.StatusCode, text.StartsWith('{') ? JsonDocument.Parse(text).RootElement.Clone() : default);
        }

        public Task<(HttpStatusCode Status, JsonElement Body)> Copy(string path, string folder, string? conflict = null, Guid? from = null, Guid? to = null) =>
            Send(HttpMethod.Post, "/api/remote/copy", new { from = from ?? From, path, to = to ?? To, folder, conflict });

        public Task<(HttpStatusCode Status, JsonElement Body)> Upload(string folder, string name, byte[] data, string conflict = "ask", Action<HttpRequestMessage>? change = null) =>
            Send(HttpMethod.Post, $"/api/remote/sftp/{To}/upload?path={Uri.EscapeDataString(folder)}&name={Uri.EscapeDataString(name)}&conflict={conflict}", data, change: change);

        /// <summary>The state of a copy once it has ended.</summary>
        public async Task<JsonElement> End((HttpStatusCode Status, JsonElement Body) started)
        {
            Assert.True(started.Status == HttpStatusCode.OK, $"{started.Status} {started.Body}");
            var id = started.Body.GetProperty("id").GetGuid();
            await kit.App.Services.GetRequiredService<CopyJobs>().Find(Person, id)!.Done.WaitAsync(TimeSpan.FromSeconds(30));
            return (await Send(HttpMethod.Get, $"/api/remote/copy/{id}")).Body;
        }

        public async Task<List<(string Event, string Detail)>> History() =>
            await kit.App.Services.GetRequiredService<DataSources>().Read.QueryAsync("select event, detail from account_audit where event like 'remote.%' order by id", r => (r.GetString(0), r.GetString(1)), default);
    }

    private static async Task<Guid> Connection(AppKit kit, Guid person, string address, bool trusted = true, bool askEachTime = false)
    {
        var access = (await kit.App.Services.GetRequiredService<IJulOsLink>().OpenAsync(person, default)).Value;
        var book = kit.App.Services.GetRequiredService<ConnectionBook>();
        var saved = await book.SaveAsync(access, new ConnectionInput(null, 0, "Box " + address, "ssh", Address: address, User: "t", Password: askEachTime ? null : Password, AskEachTime: askEachTime), default);
        Assert.True(saved.Ok, saved.Error?.Code);
        if (trusted) Assert.True((await book.RememberTrustAsync(access, saved.Value.Id, TrustKind.HostKey, FakeComputers.Key.Id, default)).Ok);
        return saved.Value.Id;
    }

    private static async Task<World> Start(bool on = true, int? copyMaxMb = null)
    {
        var computers = new FakeComputers();
        var kit = await AppKit.StartAsync(configure: b => b.Services.AddSingleton<ISftpConnector>(computers));
        var admin = await kit.AddPersonAsync("Test Admin", Roles.Admin);
        var person = await kit.AddPersonAsync("Test Member", "member");
        var fields = new Dictionary<string, string> { ["remote.keep_seconds"] = "300", ["remote.max_sessions"] = "8" };
        if (on) fields[SessionSettingRules.TerminalUpload] = "1";
        if (copyMaxMb is { } mb) fields[SessionSettingRules.CopyMaxMb] = mb.ToString();
        var save = kit.Get("/settings/remote", admin.Token);
        save.Method = HttpMethod.Post;
        save.Headers.Add("X-Base", "1");
        save.Headers.Add("Origin", "http://localhost");
        save.Content = new FormUrlEncodedContent(fields);
        Assert.Equal(HttpStatusCode.SeeOther, (await kit.Client.SendAsync(save)).StatusCode);
        var world = new World(kit, computers) { Person = person.Id, Token = person.Token, From = await Connection(kit, person.Id, A), To = await Connection(kit, person.Id, B) };
        world.DiskB.Folder("/home/t/in");
        return world;
    }

    private static string Code(JsonElement body) => body.GetProperty("error").GetString()!;

    [Fact]
    public async Task A_file_arrives_and_the_history_has_one_line_per_direction_without_a_name_or_a_path()
    {
        await using var w = await Start();
        w.DiskA.File("/home/t/holiday.jpg", 1, 2, 3, 4, 5);
        var end = await w.End(await w.Copy("holiday.jpg", "in"));
        Assert.Equal("done", end.GetProperty("state").GetString());
        Assert.Equal((1, 5L), (end.GetProperty("files").GetInt32(), end.GetProperty("bytes").GetInt64()));
        Assert.Equal(new byte[] { 1, 2, 3, 4, 5 }, w.DiskB.Read("/home/t/in/holiday.jpg"));
        Assert.Equal(["holiday.jpg"], w.DiskB.Under("/home/t/in"));
        var lines = await w.History();
        Assert.Equal([("remote.download", $"conn={w.From:D} files=1 bytes=5 via=sftp result=ok"), ("remote.upload", $"conn={w.To:D} files=1 bytes=5 via=sftp result=ok")], lines);
    }

    [Fact]
    public async Task A_folder_goes_with_its_tree_links_and_hostile_names_are_left_out_and_counted()
    {
        await using var w = await Start();
        w.DiskA.Folder("/home/t/pics").File("/home/t/pics/a", 1).Folder("/home/t/pics/sub").File("/home/t/pics/sub/b", 2)
            .LinkTo("/home/t/pics/loop", "/home/t/pics").LinkTo("/home/t/pics/out", "/home/t")
            .File("/home/t/pics/\0../x", 3).File("/home/t/pics/\0a/b", 4).File("/home/t/pics/\0.", 5).File("/home/t/pics/\0n\nl", 6);
        var end = await w.End(await w.Copy("pics", "in"));
        Assert.Equal("done", end.GetProperty("state").GetString());
        Assert.Equal((2, 4), (end.GetProperty("links").GetInt32(), end.GetProperty("skipped").GetInt32()));
        Assert.Equal(["pics", "pics/a", "pics/sub", "pics/sub/b"], w.DiskB.Under("/home/t/in"));
        // nothing appeared anywhere else
        Assert.Equal(["in", "in/pics", "in/pics/a", "in/pics/sub", "in/pics/sub/b"], w.DiskB.Under("/home/t"));
    }

    [Theory]
    [InlineData(true)]      // the write breaks
    [InlineData(false)]     // the read ends early
    public async Task A_break_in_the_middle_leaves_no_half_file_and_the_old_one_whole(bool write)
    {
        await using var w = await Start();
        w.DiskA.File("/home/t/f", [.. Enumerable.Repeat((byte)1, 40)]);
        w.DiskB.File("/home/t/in/f", 7, 7);
        if (write) w.DiskB.CutWriteAfter = 8; else w.DiskA.CutRead = ("/home/t/f", 8);
        var end = await w.End(await w.Copy("f", "in", "replace"));
        Assert.Equal("failed", end.GetProperty("state").GetString());
        Assert.Equal(write ? CopyCodes.WriteFailed : CopyCodes.Length, end.GetProperty("error").GetString());
        Assert.Equal(new byte[] { 7, 7 }, w.DiskB.Read("/home/t/in/f"));
        Assert.Equal(["f"], w.DiskB.Under("/home/t/in"));
        Assert.All(await w.History(), l => Assert.EndsWith("result=failed", l.Detail));
    }

    [Fact]
    public async Task A_cancel_stops_the_copy_and_removes_the_part_and_only_two_run_at_once()
    {
        await using var w = await Start();
        w.DiskA.File("/home/t/f", [.. Enumerable.Repeat((byte)1, 5000)]).File("/home/t/g", 1).File("/home/t/h", 1);
        using var hold = new ManualResetEventSlim();
        w.DiskA.OnRead = () => hold.Wait(TimeSpan.FromSeconds(30));
        var first = await w.Copy("f", "in");
        var second = await w.Copy("g", "in");
        var third = await w.Copy("h", "in");
        Assert.Equal((HttpStatusCode.TooManyRequests, CopyCodes.Busy), (third.Status, Code(third.Body)));
        var busy = await w.Upload("in", "u", [1]);
        Assert.Equal(CopyCodes.Busy, Code(busy.Body));
        var id = first.Body.GetProperty("id").GetGuid();
        Assert.Equal(HttpStatusCode.NoContent, (await w.Send(HttpMethod.Post, $"/api/remote/copy/{id}/cancel")).Status);
        hold.Set();
        Assert.Equal("cancelled", (await w.End(first)).GetProperty("state").GetString());
        Assert.Equal("done", (await w.End(second)).GetProperty("state").GetString());
        Assert.Equal(["g"], w.DiskB.Under("/home/t/in"));
        Assert.Contains(await w.History(), l => l.Detail.EndsWith("result=cancelled", StringComparison.Ordinal));
    }

    [Fact]
    public async Task An_existing_target_is_asked_about_numbered_or_replaced()
    {
        await using var w = await Start();
        w.DiskA.File("/home/t/n.txt", 1).Folder("/home/t/d").File("/home/t/d/new", 2).File("/home/t/d/same", 3);
        w.DiskB.File("/home/t/in/n.txt", 9).Folder("/home/t/in/d").File("/home/t/in/d/same", 9).File("/home/t/in/d/kept", 9);

        var asked = await w.Copy("n.txt", "in");
        Assert.Equal((HttpStatusCode.Conflict, CopyCodes.Exists, "n.txt"), (asked.Status, Code(asked.Body), asked.Body.GetProperty("fields").GetProperty("name").GetString()));
        await w.End(await w.Copy("n.txt", "in", "keepBoth"));
        Assert.Equal(new byte[] { 9 }, w.DiskB.Read("/home/t/in/n.txt"));
        Assert.Equal(new byte[] { 1 }, w.DiskB.Read("/home/t/in/n (2).txt"));
        await w.End(await w.Copy("n.txt", "in", "replace"));
        Assert.Equal(new byte[] { 1 }, w.DiskB.Read("/home/t/in/n.txt"));

        await w.End(await w.Copy("d", "in", "keepBoth"));
        Assert.Equal(new byte[] { 3 }, w.DiskB.Read("/home/t/in/d (2)/same"));
        // replace on a folder merges: what clashes is replaced, what else is there stays
        await w.End(await w.Copy("d", "in", "replace"));
        Assert.Equal(new byte[] { 3 }, w.DiskB.Read("/home/t/in/d/same"));
        Assert.Equal(new byte[] { 9 }, w.DiskB.Read("/home/t/in/d/kept"));
        Assert.Equal(new byte[] { 2 }, w.DiskB.Read("/home/t/in/d/new"));

        w.DiskA.Folder("/home/t/n2");
        w.DiskB.File("/home/t/in/n2", 4);
        var kind = await w.Copy("n2", "in", "replace");
        Assert.Equal(CopyCodes.ExistsKind, Code(kind.Body));
    }

    [Fact]
    public async Task The_same_computer_works_and_a_folder_into_itself_is_refused()
    {
        await using var w = await Start();
        w.DiskA.Folder("/home/t/d").File("/home/t/d/a", 1).Folder("/home/t/d/sub").Folder("/home/t/other");
        foreach (var folder in new[] { "d", "d/sub" })
        {
            var r = await w.Copy("d", folder, to: w.From);
            Assert.Equal(CopyCodes.IntoItself, Code(r.Body));
        }
        await w.End(await w.Copy("d", "other", to: w.From));
        Assert.Equal(new byte[] { 1 }, w.DiskA.Read("/home/t/other/d/a"));
        await w.End(await w.Copy("d/a", "d", "keepBoth", to: w.From));
        Assert.Equal(new byte[] { 1 }, w.DiskA.Read("/home/t/d/a (2)"));
    }

    [Fact]
    public async Task The_limits_stop_a_copy_before_anything_is_written()
    {
        await using var w = await Start(copyMaxMb: 1);
        w.DiskA.Folder("/home/t/big").File("/home/t/big/x", new byte[700_000]).File("/home/t/big/y", new byte[700_000]);
        var deep = "/home/t/deep";
        for (var i = 0; i <= SftpPaths.MaxDepth + 1; i++) { w.DiskA.Folder(deep); deep += "/d"; }
        w.DiskA.Folder("/home/t/many");
        for (var i = 0; i <= SftpPaths.MaxZipEntries; i++) w.DiskA.File($"/home/t/many/{i}");
        foreach (var (name, code) in new[] { ("big", CopyCodes.TooBig), ("deep", CopyCodes.TooDeep), ("many", CopyCodes.TooManyEntries) })
        {
            var end = await w.End(await w.Copy(name, "in"));
            Assert.Equal(("failed", code), (end.GetProperty("state").GetString(), end.GetProperty("error").GetString()));
        }
        Assert.Empty(w.DiskB.Under("/home/t/in"));
    }

    [Fact]
    public async Task A_folder_download_reports_what_it_left_out_and_beyond_a_limit_it_fails_with_the_reason()
    {
        await using var w = await Start();
        w.DiskA.Folder("/home/t/pics").File("/home/t/pics/a", 1).LinkTo("/home/t/pics/loop", "/home/t");
        w.DiskA.Folder("/home/t/many");
        for (var i = 0; i <= SftpPaths.MaxZipEntries; i++) w.DiskA.File($"/home/t/many/{i}");

        var whole = await w.Kit.Client.SendAsync(w.Kit.Get($"/api/remote/sftp/{w.From}?op=zip&path=pics&report=report-0001", w.Token));
        Assert.Equal(HttpStatusCode.OK, whole.StatusCode);
        using (var zip = new System.IO.Compression.ZipArchive(new MemoryStream(await whole.Content.ReadAsByteArrayAsync())))
            Assert.Equal(["NOT-INCLUDED.txt", "pics/a"], zip.Entries.Select(e => e.FullName).Order(StringComparer.Ordinal));
        var report = await w.Send(HttpMethod.Get, "/api/remote/zip/report-0001");
        Assert.Equal(("done", 0, 1), (report.Body.GetProperty("state").GetString(), report.Body.GetProperty("leftOut").GetInt32(), report.Body.GetProperty("links").GetInt32()));

        var refused = await w.Send(HttpMethod.Get, $"/api/remote/sftp/{w.From}?op=zip&path=many&report=report-0002");
        Assert.Equal((HttpStatusCode.RequestEntityTooLarge, "files.zip_too_many"), (refused.Status, Code(refused.Body)));
        report = await w.Send(HttpMethod.Get, "/api/remote/zip/report-0002");
        Assert.Equal(("failed", "files.zip_too_many"), (report.Body.GetProperty("state").GetString(), report.Body.GetProperty("error").GetString()));

        var other = await w.Kit.AddPersonAsync("Other Member", "member");
        Assert.Equal(HttpStatusCode.NotFound, (await w.Send(HttpMethod.Get, "/api/remote/zip/report-0001", token: other.Token)).Status);
    }

    [Fact]
    public async Task Another_persons_connection_and_copy_are_not_found()
    {
        await using var w = await Start();
        w.DiskA.File("/home/t/f", 1);
        var other = await w.Kit.AddPersonAsync("Other Member", "member");
        var theirs = await Connection(w.Kit, other.Id, "192.0.2.13");
        foreach (var r in new[] { await w.Copy("f", "in", from: theirs), await w.Copy("f", "in", to: theirs) })
            Assert.Equal((HttpStatusCode.NotFound, SftpFiles.NotFound), (r.Status, Code(r.Body)));

        var mine = await w.Copy("f", "in");
        await w.End(mine);
        var id = mine.Body.GetProperty("id").GetGuid();
        Assert.Equal(CopyCodes.Gone, Code((await w.Send(HttpMethod.Get, $"/api/remote/copy/{id}", token: other.Token)).Body));
        Assert.Equal(CopyCodes.Gone, Code((await w.Send(HttpMethod.Post, $"/api/remote/copy/{id}/cancel", token: other.Token)).Body));
    }

    [Fact]
    public async Task A_host_key_that_is_not_stored_and_a_password_asked_each_time_are_said_with_their_code()
    {
        await using var w = await Start();
        var unknown = await Connection(w.Kit, w.Person, "192.0.2.14", trusted: false);
        var asks = await Connection(w.Kit, w.Person, "192.0.2.15", askEachTime: true);
        Assert.Equal(SftpFiles.HostKey, Code((await w.Copy("f", "in", to: unknown)).Body));
        Assert.Equal("session.password_needed", Code((await w.Copy("f", "in", from: asks)).Body));
    }

    [Fact]
    public async Task With_the_switch_off_nothing_is_written()
    {
        await using var w = await Start(on: false);
        w.DiskA.File("/home/t/f", 1);
        foreach (var r in new[] { await w.Copy("f", "in"), await w.Upload("in", "u", [1]) })
            Assert.Equal((HttpStatusCode.Forbidden, CopyCodes.Off), (r.Status, Code(r.Body)));
        Assert.Empty(w.DiskB.Under("/home/t/in"));
    }

    [Fact]
    public async Task A_writing_door_needs_the_header_the_origin_and_a_session()
    {
        await using var w = await Start();
        w.DiskA.File("/home/t/f", 1);
        foreach (var strip in new[] { "X-Base", "Origin", "Cookie" })
        {
            var expected = strip == "Cookie" ? HttpStatusCode.Unauthorized : HttpStatusCode.Forbidden;
            var copy = await w.Send(HttpMethod.Post, "/api/remote/copy", new { from = w.From, path = "f", to = w.To, folder = "in" }, change: r => r.Headers.Remove(strip));
            var upload = await w.Upload("in", "u", [1], change: r => r.Headers.Remove(strip));
            var cancel = await w.Send(HttpMethod.Post, $"/api/remote/copy/{Guid.NewGuid()}/cancel", change: r => r.Headers.Remove(strip));
            Assert.Equal((expected, expected, expected), (copy.Status, upload.Status, cancel.Status));
        }
        Assert.Empty(w.DiskB.Under("/home/t/in"));
    }

    [Fact]
    public async Task An_upload_arrives_is_refused_when_taken_and_leaves_nothing_when_it_is_short()
    {
        await using var w = await Start();
        var sent = await w.Upload("in", "u.txt", [1, 2, 3]);
        Assert.Equal((HttpStatusCode.OK, "u.txt", 3L), (sent.Status, sent.Body.GetProperty("name").GetString(), sent.Body.GetProperty("bytes").GetInt64()));
        var again = await w.Upload("in", "u.txt", [4]);
        Assert.Equal((HttpStatusCode.Conflict, CopyCodes.Exists), (again.Status, Code(again.Body)));
        Assert.Equal("u (2).txt", (await w.Upload("in", "u.txt", [4], "keepBoth")).Body.GetProperty("name").GetString());
        Assert.Equal(CopyCodes.BadName, Code((await w.Upload("in", "../x", [1])).Body));
        Assert.Equal(SftpFiles.BadPath, Code((await w.Upload("in/..", "x", [1])).Body));
        Assert.Equal(CopyCodes.UploadTooBig, Code((await w.Upload("in", "x", [1], change: r => r.Content!.Headers.ContentLength = SshUploadRules.MaxBytes + 1)).Body));
        var cut = await w.Upload("in", "u.txt", [8], "replace", change: r => r.Content!.Headers.ContentLength = 5);
        Assert.NotEqual(HttpStatusCode.OK, cut.Status);
        Assert.Equal(new byte[] { 1, 2, 3 }, w.DiskB.Read("/home/t/in/u.txt"));
        Assert.Equal(["u (2).txt", "u.txt"], w.DiskB.Under("/home/t/in"));
        var lines = await w.History();
        Assert.Equal(("remote.upload", $"conn={w.To:D} files=1 bytes=3 via=sftp result=ok"), lines[0]);
        Assert.All(lines, l => Assert.DoesNotContain("u.txt", l.Detail));
    }

    [Fact]
    public async Task The_state_names_what_the_copy_is_called_on_the_target()
    {
        await using var w = await Start();
        w.DiskA.File("/home/t/n.txt", 1);
        w.DiskB.File("/home/t/in/n.txt", 9);
        Assert.Equal("n (2).txt", (await w.End(await w.Copy("n.txt", "in", "keepBoth"))).GetProperty("placed").GetString());
    }

    [Fact]
    public async Task The_server_list_has_ssh_connections_with_id_name_and_folder_only()
    {
        await using var w = await Start();
        var (status, body) = await w.Send(HttpMethod.Get, "/api/remote/file-servers");
        Assert.Equal(HttpStatusCode.OK, status);
        Assert.True(body.GetProperty("writes").GetBoolean());
        var servers = body.GetProperty("servers").EnumerateArray().ToList();
        Assert.Equal(2, servers.Count);
        Assert.All(servers, s => Assert.Equal(["folder", "id", "name"], s.EnumerateObject().Select(p => p.Name).Order()));
        Assert.DoesNotContain(A, body.ToString().Replace("Box " + A, "").Replace("Box " + B, ""));
    }

    [Fact]
    public void A_desktop_finds_the_ssh_connection_to_the_same_machine_and_one_that_signs_in_by_itself_first()
    {
        static Remote.Connections.ConnectionRow Row(int n, string kind, string address, Guid? host = null, bool ask = false) => new(new Connection(new Guid(n, 0, 0, new byte[8]), "c" + n, kind, host, address, 22, "u", "", "", "de", "", false, false, true, false, "shell", "", true, "", ask, !ask, false, null, null), 1, default, null, null, n == 7 ? "alone.example.com" : null);
        var host = Guid.NewGuid();
        Remote.Connections.ConnectionRow[] all = [Row(1, "rdp", "pc.example.com"), Row(2, "ssh", "other.example.com"), Row(3, "ssh", "PC.example.com", ask: true), Row(4, "ssh", "pc.example.com"), Row(5, "vnc", "", host), Row(6, "ssh", "", host), Row(7, "rdp", "alone.example.com")];
        Guid Id(int n) => new(n, 0, 0, new byte[8]);
        Assert.Equal(Id(4), ListFileServers.HereOf(all, Id(1)));
        Assert.Equal(Id(6), ListFileServers.HereOf(all, Id(5)));
        Assert.Equal(Id(2), ListFileServers.HereOf(all, Id(2)));
        Assert.Null(ListFileServers.HereOf(all, Id(7)));
        Assert.Null(ListFileServers.HereOf(all, Guid.Empty));
    }

    [Fact]
    public async Task A_folder_is_made_asked_about_numbered_or_used()
    {
        await using var w = await Start();
        Task<(HttpStatusCode Status, JsonElement Body)> Make(string name, string? conflict = null, string path = "in") =>
            w.Send(HttpMethod.Post, "/api/remote/folder", new { connection = w.To, path, name, conflict });

        var made = await Make("d");
        Assert.Equal((HttpStatusCode.OK, "d", "/home/t/in/d"), (made.Status, made.Body.GetProperty("name").GetString(), made.Body.GetProperty("path").GetString()));
        Assert.Equal(CopyCodes.Exists, Code((await Make("d")).Body));
        Assert.Equal("d (2)", (await Make("d", "keepBoth")).Body.GetProperty("name").GetString());
        Assert.Equal("d", (await Make("d", "replace")).Body.GetProperty("name").GetString());
        w.DiskB.File("/home/t/in/f", 1).LinkTo("/home/t/in/l", "/home/t");
        Assert.Equal(CopyCodes.ExistsKind, Code((await Make("f", "replace")).Body));
        Assert.Equal(CopyCodes.ExistsKind, Code((await Make("l", "replace")).Body));
        Assert.NotEqual(HttpStatusCode.OK, (await Make("../x")).Status);
        Assert.NotEqual(HttpStatusCode.OK, (await Make("x", path: "in/..")).Status);
        Assert.Equal(["d", "d (2)", "f", "l"], w.DiskB.Under("/home/t/in"));
    }

    [Fact]
    public async Task Writing_switched_off_makes_no_folder_and_the_list_says_it()
    {
        await using var w = await Start(on: false);
        var made = await w.Send(HttpMethod.Post, "/api/remote/folder", new { connection = w.To, path = "in", name = "d" });
        Assert.Equal(CopyCodes.Off, Code(made.Body));
        Assert.False((await w.Send(HttpMethod.Get, "/api/remote/file-servers")).Body.GetProperty("writes").GetBoolean());
        Assert.Empty(w.DiskB.Under("/home/t/in"));
    }
}

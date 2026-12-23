using System.Text.Json.Nodes;
using Remote.Connections;
using Remote.Sessions;
using Remote.Integrations.JulOs;
using Remote.Tests.Connections;

namespace Remote.Tests.Sessions;

/// <summary>The agent door of a picture session (docs/PLAN-OLD-FEEL.md, step 6): only the old list of paths, numeric window ids, a cleaned window list, and "no agent" is an answer, not an error.</summary>
public sealed class AgentDoorTests
{
    private static readonly Guid Conn = Guid.NewGuid(), Host = Guid.Parse("00000000-0000-7000-8000-0000000000b1");

    private static AgentCallBody Body(string op, string? id = null, string? app = null, string? mode = null, bool? maximize = null) => new(Conn, op, id, maximize, app, mode);

    [Theory]
    [InlineData("health", null, "GET", "/v1/health")]
    [InlineData("windows", null, "GET", "/v1/windows")]
    [InlineData("apps", null, "GET", "/v1/apps")]
    [InlineData("activate", "42", "POST", "/v1/windows/42/activate")]
    [InlineData("minimize", "7", "POST", "/v1/windows/7/minimize")]
    [InlineData("close", "999999999999", "POST", "/v1/windows/999999999999/close")]
    public void The_listed_paths_are_built_from_the_name(string op, string? id, string method, string path)
    {
        var r = AgentPaths.Build(Body(op, id));
        Assert.NotNull(r);
        Assert.Equal(method, r!.Method); Assert.Equal(path, r.Path);
    }

    [Theory]
    [InlineData("")] [InlineData("../../auth/logout-others?")] [InlineData("1/../2")] [InlineData("12a")] [InlineData("1234567890123")] [InlineData("-1")] [InlineData("１２")] [InlineData(null)]
    public void A_window_id_that_is_not_a_number_of_at_most_twelve_digits_is_refused(string? id)
    {
        foreach (var op in new[] { "activate", "minimize", "close" }) Assert.Null(AgentPaths.Build(Body(op, id)));
        Assert.NotNull(Body("close", id).Check());
    }

    [Theory]
    [InlineData("shutdown")] [InlineData("sysinfo")] [InlineData("v1/health")] [InlineData("/v1/host/sysinfo")] [InlineData("")] [InlineData(null)]
    public void An_operation_off_the_list_is_refused(string? op) => Assert.NotNull(Body(op!).Check());

    [Fact]
    public void Launch_and_mode_take_only_what_the_old_door_took()
    {
        Assert.Null(AgentPaths.Build(Body("launch")));
        Assert.Null(AgentPaths.Build(Body("launch", app: new string('a', 201))));
        Assert.Equal("/v1/apps/launch", AgentPaths.Build(Body("launch", app: "notepad"))!.Path);
        Assert.Equal("desktop", AgentPaths.Build(Body("mode", mode: "desktop"))!.Body!["mode"]!.GetValue<string>());
        Assert.Null(AgentPaths.Build(Body("mode", mode: "root")));
        Assert.NotNull(Body("mode", mode: "x").Check());
    }

    [Fact]
    public void Sanitize_keeps_only_windows_with_a_numeric_id()
    {
        var json = JsonNode.Parse("""{"windows":[{"id":5,"title":"a"},{"id":"../x","title":"b"},{"id":-1},{"title":"no id"},{"id":1.5},{"id":1000000000000},{"id":123456789012}],"workarea":{"x":0}}""");
        var clean = WindowList.Sanitize(json)!.AsObject();
        var ids = clean["windows"]!.AsArray().Select(w => w!["id"]!.ToString()).ToArray();
        Assert.Equal(["5", "123456789012"], ids);
        Assert.NotNull(clean["workarea"]);
    }

    [Fact]
    public void Sanitize_leaves_anything_else_as_it_is()
    {
        Assert.Null(WindowList.Sanitize(null));
        var other = JsonNode.Parse("""{"error":"x"}""");
        Assert.Same(other, WindowList.Sanitize(other));
    }

    private static (AgentDoor Door, FakeDoors Fake) Make() { var fake = new FakeDoors(); return (new AgentDoor(fake), fake); }

    [Fact]
    public async Task A_connection_without_a_machine_has_no_agent_and_nothing_is_asked()
    {
        var (door, fake) = Make();
        var r = await door.CallAsync(FakeDoors.Access, null, Body("health"), default);
        Assert.True(r.Ok); Assert.False(r.Value!.Available); Assert.Empty(fake.AgentCalls);
    }

    [Theory]
    [InlineData(DoorFailure.NoAgent)] [InlineData(DoorFailure.AgentOffline)]
    public async Task No_agent_or_an_offline_agent_is_available_false_not_an_error(DoorFailure failure)
    {
        var (door, fake) = Make();
        fake.AgentAnswers = _ => DoorResult<AgentReply>.Fail(failure);
        var r = await door.CallAsync(FakeDoors.Access, Host, Body("windows"), default);
        Assert.True(r.Ok); Assert.False(r.Value!.Available); Assert.Null(r.Value.Body);
    }

    [Fact]
    public async Task A_key_without_the_agent_right_has_no_agent()
    {
        var (door, fake) = Make();
        var access = FakeDoors.Access with { Scopes = [JulOsLink.Vault] };
        Assert.False((await door.CallAsync(access, Host, Body("health"), default)).Value!.Available);
        Assert.Empty(fake.AgentCalls);
    }

    [Fact]
    public async Task The_window_list_is_cleaned_on_its_way_to_the_page_and_asked_of_the_right_machine()
    {
        var (door, fake) = Make();
        fake.AgentAnswers = _ => new DoorResult<AgentReply>(new AgentReply(200, JsonNode.Parse("""{"windows":[{"id":3,"title":"ok"},{"id":"../../x"}]}""")));
        var r = await door.CallAsync(FakeDoors.Access, Host, Body("windows"), default);
        Assert.True(r.Value!.Available);
        Assert.Contains("\"id\":3", r.Value.Body); Assert.DoesNotContain("../", r.Value.Body);
        Assert.Equal(Host, fake.AgentCalls[0].Host); Assert.Equal("/v1/windows", fake.AgentCalls[0].Request.Path);
    }

    [Fact]
    public async Task Other_failures_and_refusals_are_errors_with_a_code()
    {
        var (door, fake) = Make();
        fake.AgentAnswers = _ => DoorResult<AgentReply>.Fail(DoorFailure.AgentTimeout);
        Assert.Equal("agent.timeout", (await door.CallAsync(FakeDoors.Access, Host, Body("windows"), default)).Error!.Code);
        fake.AgentAnswers = _ => new DoorResult<AgentReply>(new AgentReply(403, null));
        Assert.Equal("agent.refused", (await door.CallAsync(FakeDoors.Access, Host, Body("close", "5"), default)).Error!.Code);
        // a request off the list never reaches the agent
        fake.AgentCalls.Clear();
        Assert.False((await door.CallAsync(FakeDoors.Access, Host, Body("close", "x/y"), default)).Ok);
        Assert.Empty(fake.AgentCalls);
    }

    [Fact]
    public async Task The_agent_path_reads_the_host_id_from_the_connection_and_never_asks_for_the_list_of_machines()
    {
        var (door, fake) = Make();
        var stored = new StoredConnection(new Connection(Conn, "Box", "rdp", Host, "", 3389, "bob", "", "", "de", "", false, false, true, false, "", "", false, "", false, false, false, null, null), ConnectionSecret.None);
        fake.Vault[ConnectionJson.KeyOf(Conn)] = (1, ConnectionJson.Write(stored));
        var book = new ConnectionBook(fake);
        var id = await book.HostIdAsync(FakeDoors.Access, Conn, default);
        Assert.True(id.Ok); Assert.Equal(Host, id.Value);
        var r = await door.CallAsync(FakeDoors.Access, id.Value, Body("windows"), default);
        Assert.True(r.Ok);
        Assert.Equal(Host, fake.AgentCalls[0].Host);                  // the host id is the connection's own
        Assert.DoesNotContain("hosts", fake.Calls);                  // and no list of machines was asked
        Assert.False((await book.HostIdAsync(FakeDoors.Access, Guid.NewGuid(), default)).Ok);   // an id that is not the person's own is an error
    }

    [Fact]
    public async Task The_load_of_the_agent_comes_with_its_sizes_and_nothing_else()
    {
        var (door, fake) = Make();
        fake.AgentAnswers = _ => new DoorResult<AgentReply>(new AgentReply(200, JsonNode.Parse("""
            {"hostname":"secret-box","addresses":[{"ip":"192.0.2.9"}],"network":{"eth0":1},"load":[2.0,1,1],"cpuCount":4,"memory":{"totalBytes":1000,"availableBytes":250},
             "disks":[{"mount":"/data","totalBytes":2000,"usedBytes":1900,"percent":95.0},{"mount":"/","totalBytes":1000,"usedBytes":400,"percent":41.4},{"mount":"/broken"}]}
            """)));
        var load = (await door.LoadAsync(FakeDoors.Access, Host, default)).Value;
        Assert.Equal((true, 50, 4, true), (load.Available, load.Cpu, load.Cores, load.CpuMean));
        Assert.Equal(new LoadSize("", 750, 1000, 75), load.Ram);
        Assert.Equal([new LoadSize("/", 400, 1000, 41), new LoadSize("/data", 1900, 2000, 95)], load.Disks);
        Assert.Equal(("GET", "/v1/host/sysinfo"), (fake.AgentCalls[0].Request.Method, fake.AgentCalls[0].Request.Path));
        Assert.DoesNotContain("secret", System.Text.Json.JsonSerializer.Serialize(load));
    }

    [Fact]
    public async Task Without_an_agent_or_with_one_that_cannot_tell_there_is_no_load()
    {
        var (door, fake) = Make();
        Assert.False((await door.LoadAsync(FakeDoors.Access, null, default)).Value.Available);
        fake.AgentAnswers = _ => DoorResult<AgentReply>.Fail(DoorFailure.NoAgent);
        Assert.False((await door.LoadAsync(FakeDoors.Access, Host, default)).Value.Available);
        fake.AgentAnswers = _ => new DoorResult<AgentReply>(new AgentReply(404, null));
        Assert.False((await door.LoadAsync(FakeDoors.Access, Host, default)).Value.Available);
        fake.AgentAnswers = _ => DoorResult<AgentReply>.Fail(DoorFailure.Busy);
        Assert.False((await door.LoadAsync(FakeDoors.Access, Host, default)).Ok);
    }

    [Fact]
    public void What_the_agent_does_not_say_is_left_out_and_never_made_up()
    {
        var load = SysInfo.Read(JsonNode.Parse("""{"load":[9],"cpuCount":2}"""));
        Assert.Equal((100, null, 0), (load.Cpu, load.Ram, load.Disks!.Count));
        Assert.Same(MachineLoad.None, SysInfo.Read(JsonNode.Parse("""{"hostname":"x","cpuCount":4,"memory":{"totalBytes":0}}""")));
        Assert.Same(MachineLoad.None, SysInfo.Read(null));
        Assert.Same(MachineLoad.None, SysInfo.Read(JsonNode.Parse("""{"load":"x","cpuCount":"4","memory":[],"disks":{}}""")));
    }
}

using System.Text.Json;
using System.Text.Json.Nodes;
using Base.Accounts;
using Base.Service;
using Microsoft.AspNetCore.Builder;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;
using Remote.Connections;
using Remote.Integrations.JulOs;
using Remote.Tests.Connections;
using Remote.Vault;

namespace Remote.Tests.Dev;

/// <summary>
/// DEV ONLY, never part of the image and skipped unless REMOTE_DEV_HOST is set: the app on a real port with JulOS in memory, a made-up person with a session, a connection of each kind and the vault address of a fake Vaultwarden, so a browser
/// can look at the session pages (tests/frontend/vault/shots.mjs). It writes what the browser needs (port, cookie, ids) to the file named in REMOTE_DEV_HOST and runs until the file named in REMOTE_DEV_STOP appears.
/// Needs the test database (BASE_TEST_DB). How to run all three: the header of <c>tests/frontend/vault/shots.mjs</c>.
/// </summary>
public sealed class VaultShotHost
{
    /// <summary>DEV ONLY: the rules of a dev host whose throwaway targets (xrdp, sshd, TigerVNC) listen on 127.0.0.1: the LAN rules without the own-network block (decision 24).</summary>
    private sealed class DevOutbound : Remote.Integrations.IOutboundPolicy
    {
        public Base.Web.Net.OutboundRules Rules(IReadOnlyList<System.Net.IPNetwork> exceptions) => TestNetwork.Loose;
    }

    private sealed class FakeLink : IJulOsLink
    {
        public ValueTask<Base.Core.Result<JulOsAccess>> OpenAsync(Guid userId, CancellationToken ct) => ValueTask.FromResult<Base.Core.Result<JulOsAccess>>(FakeDoors.Access);
    }

    [Fact]
    public async Task Serve_the_app_for_a_browser()
    {
        var hostFile = Environment.GetEnvironmentVariable("REMOTE_DEV_HOST");
        var stopFile = Environment.GetEnvironmentVariable("REMOTE_DEV_STOP");
        Assert.SkipWhen(string.IsNullOrEmpty(hostFile) || string.IsNullOrEmpty(stopFile), "REMOTE_DEV_HOST is not set (a look at the interface, not a test)");
        var vaultOrigin = Environment.GetEnvironmentVariable("REMOTE_DEV_VAULT") ?? "https://127.0.0.1:8443";
        var port = int.Parse(Environment.GetEnvironmentVariable("REMOTE_DEV_PORT") ?? "5188");
        var admin = AppKit.Database();
        var schema = "dev_" + Guid.NewGuid().ToString("N");
        await using (var source = NpgsqlDataSource.Create(admin)) await using (var cmd = source.CreateCommand($"create schema {schema}")) await cmd.ExecuteNonQueryAsync();
        var connection = new NpgsqlConnectionStringBuilder(admin) { SearchPath = schema, MaxPoolSize = 20 }.ConnectionString;
        var doors = new FakeDoors();
        var alone = Environment.GetEnvironmentVariable("REMOTE_DEV_ALONE") == "1";
        var app = RemoteHost.Build([], b =>
        {
            b.Configuration["BASE_DB"] = connection;
            b.Configuration["BASE_SECRET_KEY"] = Convert.ToBase64String(Enumerable.Repeat((byte)7, 32).ToArray());
            b.Configuration["BASE_SETUP_CODE"] = "TEST-CODE-0000";
            b.WebHost.UseSetting("urls", $"http://{Environment.GetEnvironmentVariable("REMOTE_DEV_BIND") ?? "127.0.0.1"}:{port}");          // in a container of its own (dev/own-net.sh) the port is published by Docker
            // REMOTE_DEV_ALONE=1: Remote on its own (docs/DECISIONS.md 33), the connections in its own table and no JulOS; else JulOS in memory
            if (!alone)
            {
                b.Services.AddSingleton<IJulOsDoors>(doors);
                b.Services.AddSingleton<IJulOsLink>(new FakeLink());
            }
            // REMOTE_DEV_REALNET=1: the real rules (decision 24), for a look at a target in a network of our own; the swapped ones hid for days that the live app refused such a machine
            if (Environment.GetEnvironmentVariable("REMOTE_DEV_REALNET") != "1") b.Services.AddSingleton<Remote.Integrations.IOutboundPolicy>(new DevOutbound());     // the throwaway targets sit on 127.0.0.1: only this dev host (never the image) lets a session reach its own machine
        });
        try
        {
            await RemoteHost.StartAsync(app);
            // REMOTE_DEV_HUB="http://127.0.0.1:5298": a desk of its own (a throwaway JulOS) may frame the pages and gets the bar and the sessions told; nothing is asked there
            if (Environment.GetEnvironmentVariable("REMOTE_DEV_HUB") is { Length: > 0 } desktop) await app.Services.GetRequiredService<Base.Web.HubSettingsStore>().SaveAsync(desktop, "made-up-client", "made-up-secret", enabled: true);
            var users = app.Services.GetRequiredService<UserStore>();
            var sessions = app.Services.GetRequiredService<SessionStore>();
            var user = await users.CreateAsync("Test Member", "!no-password-matches-this", "made-up-secret", confirmed: true, [], ["admin"], replacePending: false);
            var token = await sessions.CreateAsync(user.Id, "127.0.0.1", "dev shot");
            var book = app.Services.GetRequiredService<ConnectionBook>();
            var access = alone ? JulOsAccess.Own(user.Id) : FakeDoors.Access;
            var rdp = (await book.SaveAsync(access, new ConnectionInput(null, 0, "Büro-PC", "rdp", Address: "192.0.2.10", User: "admin", Password: "made-up-secret-pw"), default)).Value.Id;
            var ssh = (await book.SaveAsync(access, new ConnectionInput(null, 0, "Server", "ssh", Address: "192.0.2.20", User: "root", Password: "made-up-secret-pw"), default)).Value.Id;
            // REMOTE_DEV_RDP = "127.0.0.1:3390,user,password" (throwaway values of a local test target): one more connection that goes there, behind a made-up machine whose agent is a fake that
            // answers the window list (REMOTE_DEV_WORKAREA names a file with {"x":..,"y":..,"w":..,"h":..,"mw":..,"mh":..}, read at every call, so a script can write the measured size into it)
            Guid? desk = null, deskHost = null, term = null;
            if (Environment.GetEnvironmentVariable("REMOTE_DEV_RDP") is { Length: > 0 } rdpTarget)
            {
                var parts = rdpTarget.Split(',');
                var hostId = Guid.Parse("00000000-0000-7000-8000-0000000000d1"); deskHost = hostId;
                doors.Hosts = [new HostRow(hostId, "Test-Desktop", parts[0].Split(':')[0], "linux", new HostAgent(true, "0", "linux", "desktop", [], DateTimeOffset.UnixEpoch))];
                var workarea = Environment.GetEnvironmentVariable("REMOTE_DEV_WORKAREA");
                doors.AgentAnswers = req =>
                {
                    JsonNode? body = req.Path switch
                    {
                        "/v1/health" => JsonNode.Parse("{\"version\":\"0\",\"platform\":\"linux\"}"),
                        "/v1/windows" => JsonNode.Parse("{\"mode\":\"desktop\",\"windows\":[{\"id\":101,\"title\":\"Terminal\",\"class\":\"Xfce4-terminal\",\"app\":\"Terminal\",\"active\":true,\"minimized\":false},{\"id\":102,\"title\":\"Files\",\"class\":\"Thunar\",\"app\":\"Files\",\"active\":false,\"minimized\":false},{\"id\":103,\"title\":\"Notes\",\"class\":\"Mousepad\",\"app\":\"Notes\",\"active\":false,\"minimized\":true},{\"id\":\"../../x\",\"title\":\"bad\"}]}"),
                        // the raw answer of a real agent, with names and addresses: AgentDoor cuts it down to cpu 23, ram 61, disk 81 before it reaches the browser
                        "/v1/host/sysinfo" => JsonNode.Parse("{\"hostname\":\"made-up-box\",\"load\":[0.92,0.8,0.7],\"cpuCount\":4,\"memory\":{\"totalBytes\":8000000000,\"availableBytes\":3120000000},\"disks\":[{\"mount\":\"/data\",\"totalBytes\":3999000000000,\"usedBytes\":3700000000000,\"percent\":95.0},{\"mount\":\"/\",\"totalBytes\":157800000000,\"usedBytes\":126700000000,\"percent\":81.2}],\"addresses\":[{\"ip\":\"192.0.2.33\"}]}"),
                        "/v1/apps" => JsonNode.Parse("{\"apps\":[{\"id\":\"mousepad.desktop\",\"name\":\"Mousepad\"},{\"id\":\"thunar.desktop\",\"name\":\"Files\"}]}"),
                        _ => null,
                    };
                    if (req.Path == "/v1/windows" && body is JsonObject o && workarea is { Length: > 0 } f && File.Exists(f)) o["workarea"] = JsonNode.Parse(File.ReadAllText(f));
                    return new DoorResult<AgentReply>(new AgentReply(200, body));
                };
                desk = (await book.SaveAsync(access, new ConnectionInput(null, 0, "Test-Desktop", "rdp", Address: alone ? "127.0.0.1" : "", HostId: alone ? null : hostId, Port: int.Parse(parts[0].Split(':')[1]), User: parts[1], Password: parts[2]), default)).Value.Id;
            }
            // REMOTE_DEV_RDP2 = "127.0.0.1:3391,user,password[,layout]": a second desktop by its address (files from one computer to the other, another keyboard layout)
            Guid? desk2 = null;
            if (Environment.GetEnvironmentVariable("REMOTE_DEV_RDP2") is { Length: > 0 } second)
            {
                var parts = second.Split(',');
                desk2 = (await book.SaveAsync(access, new ConnectionInput(null, 0, "Test-Desktop 2", "rdp", Address: parts[0].Split(':')[0], Port: int.Parse(parts[0].Split(':')[1]), User: parts[1], Password: parts[2], Layout: parts.Length > 3 ? parts[3] : "de"), default)).Value.Id;
            }
            // REMOTE_DEV_SSH = "127.0.0.1:2222,user,password" (a throwaway sshd on this machine): one more terminal connection; with REMOTE_DEV_RDP set it sits behind the same made-up machine (so the agent's windows and load show)
            if (Environment.GetEnvironmentVariable("REMOTE_DEV_SSH") is { Length: > 0 } sshTarget)
            {
                var parts = sshTarget.Split(',');
                term = (await book.SaveAsync(access, new ConnectionInput(null, 0, "Test-Shell", "ssh", Address: alone || deskHost is null ? parts[0].Split(':')[0] : "", HostId: alone ? null : deskHost, Port: int.Parse(parts[0].Split(':')[1]), User: parts[1], Password: parts[2]), default)).Value.Id;
            }
            app.Services.GetRequiredService<VaultAddress>().Apply(new Dictionary<string, string> { [VaultSettingRules.Address] = JsonSerializer.Serialize(vaultOrigin) });
            // REMOTE_DEV_COUNT=9: so many machines on the start (made-up names); 1: only the desktop, for a look at each form of the start
            if (int.TryParse(Environment.GetEnvironmentVariable("REMOTE_DEV_COUNT"), out var count))
            {
                (string Name, string Kind, string Label, string Colour)[] more = [("cubi", "ssh", "", "2"), ("Proxmox", "ssh", "PVE", "5"), ("Home Assistant", "ssh", "", "4"), ("Notebook", "rdp", "NB", "3"), ("Backup", "ssh", "BAK", "6")];
                var have = (await book.ListAsync(access, default)).Value.Connections;
                if (count == 1) foreach (var r in have.Where(r => r.Connection.Id != desk)) await book.DeleteAsync(access, r.Connection.Id, default);
                foreach (var (name, i) in more.Take(Math.Max(0, count - have.Count)).Select((x, i) => (x, i)))
                    await book.SaveAsync(access, new ConnectionInput(null, 0, name.Name, name.Kind, Address: $"192.0.2.{60 + i}", User: "admin", Password: "made-up-secret-pw", Colour: name.Colour, Label: name.Label), default);
            }
            await File.WriteAllTextAsync(hostFile!, JsonSerializer.Serialize(new { port, cookie = Cookies.SessionName(new AppId(RemoteHost.AppIdValue), https: false), token, rdp, ssh, desk, desk2, term }));
            // a file named like the stop file with ".down": JulOS does not answer while it is there
            while (!File.Exists(stopFile!)) { doors.VaultDown = File.Exists(stopFile + ".down"); await Task.Delay(300); }
        }
        finally
        {
            await app.DisposeAsync();
            await using var source = NpgsqlDataSource.Create(admin);
            await using var cmd = source.CreateCommand($"drop schema {schema} cascade");
            await cmd.ExecuteNonQueryAsync();
        }
    }
}

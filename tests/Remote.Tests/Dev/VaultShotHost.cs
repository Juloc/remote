using System.Text.Json;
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
        var app = RemoteHost.Build([], b =>
        {
            b.Configuration["BASE_DB"] = connection;
            b.Configuration["BASE_SECRET_KEY"] = Convert.ToBase64String(Enumerable.Repeat((byte)7, 32).ToArray());
            b.Configuration["BASE_SETUP_CODE"] = "TEST-CODE-0000";
            b.WebHost.UseSetting("urls", $"http://127.0.0.1:{port}");
            b.Services.AddSingleton<IJulOsDoors>(doors);
            b.Services.AddSingleton<IJulOsLink>(new FakeLink());
        });
        try
        {
            await RemoteHost.StartAsync(app);
            var users = app.Services.GetRequiredService<UserStore>();
            var sessions = app.Services.GetRequiredService<SessionStore>();
            var user = await users.CreateAsync("Test Member", "!no-password-matches-this", "made-up-secret", confirmed: true, [], ["admin"], replacePending: false);
            var token = await sessions.CreateAsync(user.Id, "127.0.0.1", "dev shot");
            var book = app.Services.GetRequiredService<ConnectionBook>();
            var rdp = (await book.SaveAsync(FakeDoors.Access, new ConnectionInput(null, 0, "Büro-PC", "rdp", Address: "192.0.2.10", User: "admin", Password: "made-up-secret-pw"), default)).Value.Id;
            var ssh = (await book.SaveAsync(FakeDoors.Access, new ConnectionInput(null, 0, "Server", "ssh", Address: "192.0.2.20", User: "root", Password: "made-up-secret-pw"), default)).Value.Id;
            app.Services.GetRequiredService<VaultAddress>().Apply(new Dictionary<string, string> { [VaultSettingRules.Address] = JsonSerializer.Serialize(vaultOrigin) });
            await File.WriteAllTextAsync(hostFile!, JsonSerializer.Serialize(new { port, cookie = Cookies.SessionName(new AppId(RemoteHost.AppIdValue), https: false), token, rdp, ssh }));
            while (!File.Exists(stopFile!)) await Task.Delay(300);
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

using Base.Accounts;
using Base.Core;
using Base.Data;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Base.Service;
using Base.Ui;
using Base.Web;
using Remote.Connections;
using Remote.Integrations;
using Remote.Integrations.Display;
using Remote.Integrations.Display.Video;
using Remote.Integrations.JulOs;
using Remote.Integrations.Ssh;
using Remote.Sessions;
using Remote.Vault;
using Remote.Workers;

namespace Remote;

/// <summary>
/// The start app's own part of an app on 1.0: its definition (id, name, roles with their permissions, migrations) and the four calls of the base. Everything else (the data sources,
/// the accounts, the door, the guard, the headers, the texts and files) is the base's.
/// </summary>
public static class RemoteHost
{
    public const string AppIdValue = "remote";

    /// <summary>The app's definition. The roles and their permissions are the one table of SEC-03; the role "admin" holds every permission and names none. Connections are kept in the app's own table, or in the vault of JulOS when it is connected (docs/DECISIONS.md 33).</summary>
    public static BaseAppOptions Options => new(AppIdValue, "Remote", typeof(RemoteHost).Assembly)
    {
        Description = new Localized("Remote desktop (RDP, VNC) and terminal (SSH) for your machines.", "Fernzugriff auf Desktop (RDP, VNC) und Terminal (SSH) für deine Rechner."),
        Icon = "monitor",
        Migrations = [MigrationSet.FromAssembly(typeof(RemoteHost).Assembly, AppIdValue)],
        Settings = [.. SessionSettingRules.All, .. VaultSettingRules.All],
        // the in-browser vault (SEC-02, decision 450): Argon2 runs as WebAssembly, and the browser fetches the encrypted vault from the one Vaultwarden the administrator named (cached in memory, no I/O per request)
        AllowWasm = true,
        ConnectSources = sp => sp.GetRequiredService<VaultAddress>().Sources,
        Dock = true,                             // the sessions are windows of the desk's taskbar (baseDesk.open, decision 21)
        Embeddable = true,                       // opens as a window of the JulOS desk (the hub frames it, SEC-01; owner 10 Dec)
        HubScopes = JulOsLink.HubScopes,         // JulOS is the hub: one connection carries the sign-in, the AI and these rights (decision 416)
        RawDoors = SessionDoors.Raw,
        // the menu: the connections (and the sessions they open), the settings at the foot (and in the person menu)
        Places =
        [
            new("/connections", "rs.connections", "monitor", RemotePermissions.Use, Also: ["/session"]),
            new("/settings", "settings.title", "sliders", Permissions.Session, Foot: true),
            // the settings of the sessions: an area of the settings menu under Administration (UI-12), for whoever holds the right to change the installation
            new("/settings/remote", "rs.set.sessions", "sliders", BasePermissions.Settings, MenuOnly: true, SettingsGroup: "settings.group.system", SubKey: "rs.set.sub"),
        ],
        Roles =
        [
            new(Roles.Admin, new Localized("Administrator", "Administration")),
            new("member", new Localized("Member", "Mitglied"), [RemotePermissions.Use]),
        ],
    };

    /// <summary>The one demo right the start app may grant to a connected app (CONTRACT-03), behind the flag <see cref="ConnectDemoFlag"/>: it shows how an app declares its scopes; nothing in the start app reads what it allows.</summary>
    public static ConnectOptions ConnectDemo => new() { Scopes = [new("demo.read", "connect.scope.demo")] };

    /// <summary>The command-line flag that makes the start app offer connect with <see cref="ConnectDemo"/>. Off by default: without it <c>/connect</c> and <c>/api/connect/…</c> are not there.</summary>
    public const string ConnectDemoFlag = "--connect-demo";

    /// <summary>The flag that gives the start app a desk with three made-up apps (decision 398): the search of the desktop at <c>/desk/search</c>, shown in the catalogue's demo desk. It needs connect, so it turns that on too.</summary>
    public const string DeskDemoFlag = "--desk-demo";

    /// <summary>
    /// Makes the app. The connection string comes from the setting BASE_DB. <paramref name="configure"/> lets a test change the host (for example the test server); <paramref name="options"/> lets it
    /// change the app's definition (a place of the menu that only some roles may open).
    /// </summary>
    public static WebApplication Build(string[] args, Action<WebApplicationBuilder>? configure = null, Func<BaseAppOptions, BaseAppOptions>? options = null)
    {
        var builder = WebApplication.CreateSlimBuilder(args);
        configure?.Invoke(builder);
        var definition = options is null ? Options : options(Options);
        if (args.Contains(ConnectDemoFlag) || args.Contains(DeskDemoFlag)) definition = definition with { Connect = ConnectDemo };
        if (args.Contains(DeskDemoFlag))
            definition = definition with { Desk = new Base.Web.Desk.DeskOptions { Apps = _ => [new("todo", "Todo", "/icon.svg", "/"), new("calendar", "Calendar", "/icon.svg", "https://calendar.example.com/", "dates"), new("notes", "Notes", "/icon.svg", "https://notes.example.com/")] } };
        builder.AddBase(definition);
        // the doors of JulOS (vault, hosts, agent): one client, one named HttpClient without redirects (a key is never sent to where a redirect leads), and the finder of the person's access
        builder.Services.AddHttpClient(JulOsClient.ClientName).ConfigurePrimaryHttpMessageHandler(() => new SocketsHttpHandler { AllowAutoRedirect = false, ConnectTimeout = TimeSpan.FromSeconds(5) });
        builder.Services.TryAddSingleton<IJulOsDoors, JulOsClient>();      // TryAdd: a test puts JulOS in memory before
        builder.Services.TryAddSingleton<IJulOsLink, JulOsLink>();
        builder.Services.AddSingleton<QuickConnections>();
        builder.Services.AddSingleton<OwnConnections>();
        builder.Services.AddSingleton(sp => new ConnectionBook(new ConnectionStores(sp.GetRequiredService<IJulOsDoors>(), sp.GetRequiredService<OwnConnections>()), sp.GetRequiredService<QuickConnections>()));
        builder.Services.AddSingleton<VaultAddress>();
        AddSessions(builder.Services);
        var app = builder.Build();
        app.UseBase();
        app.UseWebSockets(new WebSocketOptions { KeepAliveInterval = TimeSpan.FromSeconds(30) });       // the two sockets of a session (SessionDoors)
        app.MapBase();
        SessionDoors.Map(app);
        return app;
    }

    /// <summary>
    /// The engine of the sessions and what serves it (moved from JulOS): the one-time tickets, the registry of open sessions, the relays of the picture and the terminal, the encoder, and the settings the engine is told (<see cref="SessionSettings"/>).
    /// The relays start with the defaults; the first session opened reads the settings of the installation and hands them over (OPS-03). The time comes from the TimeProvider (CODE-05).
    /// </summary>
    private static void AddSessions(IServiceCollection services)
    {
        services.AddSingleton(sp => new ScreenTickets(sp.GetRequiredService<TimeProvider>()));
        services.AddSingleton(sp => new SshTickets(sp.GetRequiredService<TimeProvider>()));
        services.AddHostedService<TicketSweepWorker>();
        services.AddSingleton(new SessionRegistry(SessionSettingRules.DefaultMaxSessions));
        services.AddSingleton(sp => EncoderSelector.CreateDefault(EncoderSettings.Parse(Environment.GetEnvironmentVariable("REMOTE_ENCODER"), Environment.GetEnvironmentVariable("REMOTE_CODEC"), message => sp.GetRequiredService<ILoggerFactory>().CreateLogger("Remote.Encoder").LogWarning("{Message}", message)), sp.GetRequiredService<ILoggerFactory>().CreateLogger("Remote.Encoder")));
        services.AddSingleton(sp => new ScreenRelay(sp.GetRequiredService<ILogger<ScreenRelay>>(), registry: sp.GetRequiredService<SessionRegistry>(), encoders: sp.GetRequiredService<EncoderSelector>(),
            keep: TimeSpan.FromSeconds(SessionSettingRules.DefaultKeepSeconds), time: sp.GetRequiredService<TimeProvider>()));
        services.AddSingleton(sp => new SshRelay(sp.GetRequiredService<ILogger<SshRelay>>(), registry: sp.GetRequiredService<SessionRegistry>()));
        services.TryAddSingleton<IOutboundPolicy, RemoteOutboundPolicy>();     // what a connection may reach (decision 24); a test may register its own first
        services.AddSingleton<SessionSettings>();
        services.AddSingleton<TrustWriter>();
        services.AddSingleton<TransferAudit>();
        services.AddSingleton<SessionPlanner>();
        services.AddSingleton<AgentDoor>();
        services.TryAddSingleton<ISftpConnector, SshNetSftpConnector>();     // a test puts computers in memory before
        services.AddSingleton<SftpFiles>();
        services.AddSingleton<CopyJobs>();
    }

    /// <summary>Brings the schema up to date, writes the setup code to the log while there is no account, then starts.</summary>
    public static async Task StartAsync(WebApplication app)
    {
        await app.StartBaseAsync();
        await app.Services.GetRequiredService<VaultAddress>().LoadAsync();     // the vault's address for the content policy, from the settings
        ClipboardBridge.SweepOld(ClipboardOptions.Default.TempRoot, app.Services.GetRequiredService<TimeProvider>());     // what a crashed server left behind
        await app.StartAsync();
        LogEncoders(app);
    }

    internal static readonly TimeSpan EncoderProbeLimit = TimeSpan.FromSeconds(5);

    // Which encoder the pictures get is a question people ask the log first: once, a few lines after the start (the long report is `diag encoders`).
    // The graphics card is probed on a task of its own, so a driver that hangs cannot hold the start (or a request); after EncoderProbeLimit a warning says so.
    private static void LogEncoders(WebApplication app)
    {
        var log = app.Services.GetRequiredService<ILoggerFactory>().CreateLogger("Remote.Encoder");
        var selector = app.Services.GetRequiredService<EncoderSelector>();
        _ = Task.Run(async () =>
        {
            var lines = Task.Run(() => EncoderReport.Summary(selector));
            try
            {
                if (await Task.WhenAny(lines, Task.Delay(EncoderProbeLimit)).ConfigureAwait(false) != lines)
                {
                    log.LogWarning("The encoders did not answer within {Seconds} s (a graphics driver that hangs?); 'diag encoders' says more.", (int)EncoderProbeLimit.TotalSeconds);
                    return;
                }

                foreach (var line in await lines.ConfigureAwait(false))
                {
                    log.LogInformation("{Line}", line);
                }
            }
            catch (Exception e)
            {
                log.LogWarning(e, "The encoders could not be listed; 'diag encoders' says more.");
            }
        });
    }
}

public static class RemoteProgram
{
    /// <summary>True for <c>diag encoders</c>: the report of the encoders on stdout, no web app, no database.</summary>
    public static bool IsEncoderDiagnosis(string[] args) => args is ["diag", "encoders"];

    public static async Task<int> Main(string[] args)
    {
        if (IsEncoderDiagnosis(args))
        {
            return EncoderReport.Run(Console.Out, EncoderSettings.Parse(Environment.GetEnvironmentVariable("REMOTE_ENCODER"), Environment.GetEnvironmentVariable("REMOTE_CODEC"), Console.Error.WriteLine));
        }

        // two helpers for scripts/measure.sh, throwaway data only: a person with a real password hash and known one-time codes, and the code of the moment for a made-up secret
        if (args is ["seed-person", var name, var password, var secret, var recoveryPrefix, var count]) { await RemoteTools.SeedPersonAsync(name, password, secret, recoveryPrefix, int.Parse(count)); return 0; }
        if (args is ["code", var key]) { Console.WriteLine(RemoteTools.CodeNow(key)); return 0; }

        var app = RemoteHost.Build(args);
        await RemoteHost.StartAsync(app);
        await app.WaitForShutdownAsync();
        return 0;
    }
}

/// <summary>
/// What scripts/measure.sh needs to sign in for real: a person whose password is hashed by the base's own hasher, a made-up authenticator secret, and many one-time recovery
/// codes (a code of the app works once per 30 seconds, so a measurement of twenty sign-ins could not use it). Never a real person: the values come from the script.
/// </summary>
internal static class RemoteTools
{
    public static async Task SeedPersonAsync(string name, string password, string secret, string recoveryPrefix, int count)
    {
        var app = RemoteHost.Build([]);
        await app.StartBaseAsync();
        var users = app.Services.GetRequiredService<UserStore>();
        var hasher = app.Services.GetRequiredService<PasswordHasher>();
        var codes = Enumerable.Range(1, count).Select(i => RecoveryCodes.Hash($"{recoveryPrefix}-{i:0000}"));
        await users.CreateAsync(name, await hasher.HashAsync(password), secret, confirmed: true, codes, [Roles.Admin], replacePending: false);
    }

    public static string CodeNow(string secret) => Totp.Hotp(Base32.Decode(secret), TimeProvider.System.GetUtcNow().ToUnixTimeSeconds() / Totp.StepSeconds);
}

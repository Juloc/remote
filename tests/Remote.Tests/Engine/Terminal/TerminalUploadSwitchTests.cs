using System.Net.WebSockets;
using System.Text.Json;
using Microsoft.Extensions.Logging.Abstractions;
using Remote.Integrations;
using Remote.Integrations.Ssh;

namespace Remote.Tests.Engine.Terminal;

/// <summary>
/// What still stands before a file goes to a host through a terminal (docs/DECISIONS.md 40): the administrator's switch, asked at every file, and a name that is taken is refused until the person said to replace it. The socket's own guard
/// (session, origin, one-time ticket) is tested with the doors.
/// </summary>
public sealed class TerminalUploadSwitchTests
{
    private static readonly TimeSpan Wait = TimeSpan.FromSeconds(60);
    private static readonly Guid ConnectionId = Guid.NewGuid();

    private static SshTarget Target() => new(Guid.NewGuid(), new SshConnectOptions("ziel", 22, "tester", "geheim", 100, 30), null, null, (_, _) => Task.CompletedTask);

    private static Task RunAsync(FakeSshSession session, WebSocket server, bool upload, Func<CancellationToken, Task<bool>>? allowed, List<TransferRecord>? log = null) =>
        new SshRelay(NullLogger<SshRelay>.Instance, () => session) { UploadEnabled = upload }.RunAsync(server, Target() with { ConnectionId = ConnectionId }, SshRelayTests.Alive, CancellationToken.None, uploadAllowed: allowed,
            transferLog: log is null ? null : r => { lock (log) log.Add(r); });

    private static byte[] FileMsg(byte kind, int id, params byte[] bytes) => [kind, (byte)(id >> 24), (byte)(id >> 16), (byte)(id >> 8), (byte)id, .. bytes];
    private static byte[] Begin(int id, string name, int size) =>
        [SshProtocol.ToShellFileBegin, .. JsonSerializer.SerializeToUtf8Bytes(new Dictionary<string, object> { ["id"] = id, ["name"] = name, ["size"] = size, ["dir"] = "/srv/in", ["overwrite"] = false })];

    private static async Task<JsonElement> ResultAsync(WebSocket browser)
    {
        var m = await SshRelayTests.ReceiveAsync(browser);
        while (m[0] != SshProtocol.FromFile) m = await SshRelayTests.ReceiveAsync(browser);
        return SshRelayTests.Body(m);
    }

    private static async Task CloseAsync(WebSocket browser, Task run)
    {
        await browser.CloseAsync(WebSocketCloseStatus.NormalClosure, null, CancellationToken.None);
        await run.WaitAsync(Wait);
    }

    [Fact]
    public async Task With_the_setting_off_the_answer_is_off_and_nothing_is_written()
    {
        var session = new FakeSshSession();
        var (browser, server) = await SshRelayTests.SocketPairAsync();
        var run = RunAsync(session, server, upload: false, allowed: null);
        await SshRelayTests.ReceiveAsync(browser);
        await SshRelayTests.SendAsync(browser, Begin(1, "a.txt", 2));
        Assert.Equal(SshUploadRules.Off, (await ResultAsync(browser)).GetProperty("code").GetString());
        Assert.Equal(0, session.UploadCalls);
        await CloseAsync(browser, run);
    }

    [Fact]
    public async Task The_switch_is_asked_at_every_file_so_turning_it_off_stops_the_next_one()
    {
        var session = new FakeSshSession();
        var asked = 0;
        var (browser, server) = await SshRelayTests.SocketPairAsync();
        var records = new List<TransferRecord>();
        var run = RunAsync(session, server, upload: true, _ => Task.FromResult(Interlocked.Increment(ref asked) == 1), records);       // on for the first file only
        await SshRelayTests.ReceiveAsync(browser);
        await SshRelayTests.SendAsync(browser, Begin(1, "a.txt", 2));
        await SshRelayTests.SendAsync(browser, FileMsg(SshProtocol.ToShellFileChunk, 1, 1, 2));
        await SshRelayTests.SendAsync(browser, FileMsg(SshProtocol.ToShellFileEnd, 1));
        Assert.Equal(1, (await ResultAsync(browser)).GetProperty("ok").GetInt32());
        await SshRelayTests.SendAsync(browser, Begin(2, "b.txt", 2));
        Assert.Equal(SshUploadRules.Off, (await ResultAsync(browser)).GetProperty("code").GetString());
        Assert.Equal("a.txt", session.Uploads.Single().Request.Name);
        await CloseAsync(browser, run);
        Assert.Equal(
        [
            new TransferRecord(TransferDirection.Up, ConnectionId, 1, 2, "ok", "sftp"),
            new TransferRecord(TransferDirection.Up, ConnectionId, 0, 2, "off", "sftp"),
        ], records);
    }

    [Fact]
    public async Task A_name_that_is_taken_is_refused_unless_the_person_said_to_replace_it()
    {
        var session = new FakeSshSession { UploadFails = SshUploadRules.Exists };
        var (browser, server) = await SshRelayTests.SocketPairAsync();
        var run = RunAsync(session, server, upload: true, allowed: null);
        await SshRelayTests.ReceiveAsync(browser);
        await SshRelayTests.SendAsync(browser, Begin(1, "a.txt", 2));
        var r = await ResultAsync(browser);
        Assert.Equal((0, SshUploadRules.Exists), (r.GetProperty("ok").GetInt32(), r.GetProperty("code").GetString()));
        Assert.Empty(session.Uploads);
        await CloseAsync(browser, run);
    }
}

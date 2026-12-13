using System.Net.WebSockets;
using System.Text.Json;
using Base.Core;
using Base.Service;
using Microsoft.Extensions.Logging.Abstractions;
using Remote.Integrations;
using Remote.Integrations.Ssh;
using Remote.Sessions;

namespace Remote.Tests.Engine.Terminal;

/// <summary>
/// The step-up of a terminal upload (AUTH-15): the relay asks base's proof at every begin and refuses the file with "stepup" before anything is written; the service the page asks first declares the step-up for the framework to enforce.
/// </summary>
public sealed class TerminalUploadStepUpTests
{
    private static readonly TimeSpan Wait = TimeSpan.FromSeconds(60);

    private static SshTarget Target() => new(Guid.NewGuid(), new SshConnectOptions("ziel", 22, "tester", "geheim", 100, 30), null, null, (_, _) => Task.CompletedTask);

    private static readonly Guid ConnectionId = Guid.NewGuid();

    private static Task RunAsync(FakeSshSession session, WebSocket server, bool upload, Func<CancellationToken, Task<bool>>? proof, List<TransferRecord>? log = null) =>
        new SshRelay(NullLogger<SshRelay>.Instance, () => session) { UploadEnabled = upload }.RunAsync(server, Target() with { ConnectionId = ConnectionId }, SshRelayTests.Alive, CancellationToken.None, uploadProof: proof,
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
    public async Task Without_a_fresh_confirmation_the_file_is_refused_with_stepup_and_nothing_is_written()
    {
        var session = new FakeSshSession();
        var (browser, server) = await SshRelayTests.SocketPairAsync();
        var run = RunAsync(session, server, upload: true, _ => Task.FromResult(false));
        await SshRelayTests.ReceiveAsync(browser);
        await SshRelayTests.SendAsync(browser, Begin(1, "a.txt", 3));
        await SshRelayTests.SendAsync(browser, FileMsg(SshProtocol.ToShellFileChunk, 1, 1, 2, 3));
        await SshRelayTests.SendAsync(browser, FileMsg(SshProtocol.ToShellFileEnd, 1));
        var r = await ResultAsync(browser);
        Assert.Equal(0, r.GetProperty("ok").GetInt32());
        Assert.Equal(SshUploadRules.StepUp, r.GetProperty("code").GetString());
        Assert.Equal(0, session.UploadCalls);
        Assert.Empty(session.Uploads);
        await CloseAsync(browser, run);
    }

    [Fact]
    public async Task A_proof_that_throws_counts_as_not_proven_and_the_terminal_goes_on()
    {
        var session = new FakeSshSession();
        var (browser, server) = await SshRelayTests.SocketPairAsync();
        var records = new List<TransferRecord>();
        var run = RunAsync(session, server, upload: true, _ => throw new InvalidOperationException("the database is away"), records);
        await SshRelayTests.ReceiveAsync(browser);
        await SshRelayTests.SendAsync(browser, Begin(1, "a.txt", 3));
        Assert.Equal(SshUploadRules.StepUp, (await ResultAsync(browser)).GetProperty("code").GetString());
        await SshRelayTests.SendAsync(browser, Begin(2, "b.txt", 3));              // the session is still there
        Assert.Equal(SshUploadRules.StepUp, (await ResultAsync(browser)).GetProperty("code").GetString());
        Assert.Equal(0, session.UploadCalls);
        await CloseAsync(browser, run);
        Assert.Single(records);                                                    // two refusals in a row: one line
        Assert.Equal("stepup", records[0].Result);
    }

    [Fact]
    public async Task The_proof_is_asked_at_every_file_so_a_confirmation_that_runs_out_stops_the_next_one()
    {
        var session = new FakeSshSession();
        var asked = 0;
        var (browser, server) = await SshRelayTests.SocketPairAsync();
        var records = new List<TransferRecord>();
        var run = RunAsync(session, server, upload: true, _ => Task.FromResult(Interlocked.Increment(ref asked) == 1), records);       // fresh for the first file only
        await SshRelayTests.ReceiveAsync(browser);
        await SshRelayTests.SendAsync(browser, Begin(1, "a.txt", 2));
        await SshRelayTests.SendAsync(browser, FileMsg(SshProtocol.ToShellFileChunk, 1, 1, 2));
        await SshRelayTests.SendAsync(browser, FileMsg(SshProtocol.ToShellFileEnd, 1));
        Assert.Equal(1, (await ResultAsync(browser)).GetProperty("ok").GetInt32());
        await SshRelayTests.SendAsync(browser, Begin(2, "b.txt", 2));
        var second = await ResultAsync(browser);
        Assert.Equal(SshUploadRules.StepUp, second.GetProperty("code").GetString());
        Assert.Equal(2, asked);
        Assert.Equal("a.txt", session.Uploads.Single().Request.Name);
        await CloseAsync(browser, run);
        // audit: a line for the file that went and one for the one that was refused, with the connection, never a name
        Assert.Equal(
        [
            new TransferRecord(TransferDirection.Up, ConnectionId, 1, 2, "ok", "sftp"),
            new TransferRecord(TransferDirection.Up, ConnectionId, 0, 2, "stepup", "sftp"),
        ], records);
    }

    [Fact]
    public async Task With_the_setting_off_the_answer_is_off_and_base_is_not_asked_at_all()
    {
        var session = new FakeSshSession();
        var asked = 0;
        var (browser, server) = await SshRelayTests.SocketPairAsync();
        var run = RunAsync(session, server, upload: false, _ => { asked++; return Task.FromResult(true); });
        await SshRelayTests.ReceiveAsync(browser);
        await SshRelayTests.SendAsync(browser, Begin(1, "a.txt", 2));
        Assert.Equal(SshUploadRules.Off, (await ResultAsync(browser)).GetProperty("code").GetString());
        Assert.Equal(0, asked);
        await CloseAsync(browser, run);
    }

    [Fact]
    public async Task A_relay_given_no_proof_behaves_as_before()
    {
        var session = new FakeSshSession();
        var (browser, server) = await SshRelayTests.SocketPairAsync();
        var run = RunAsync(session, server, upload: true, proof: null);
        await SshRelayTests.ReceiveAsync(browser);
        await SshRelayTests.SendAsync(browser, Begin(1, "a.txt", 1));
        await SshRelayTests.SendAsync(browser, FileMsg(SshProtocol.ToShellFileChunk, 1, 9));
        await SshRelayTests.SendAsync(browser, FileMsg(SshProtocol.ToShellFileEnd, 1));
        Assert.Equal(1, (await ResultAsync(browser)).GetProperty("ok").GetInt32());
        await CloseAsync(browser, run);
    }

    [Fact]
    public void The_service_the_page_asks_first_declares_the_step_up_of_the_base_and_says_off_before_it_asks_anyone_to_confirm()
    {
        var relay = new SshRelay(NullLogger<SshRelay>.Instance) { UploadEnabled = false };
        var service = new AllowTerminalUpload(relay);
        Assert.Equal("terminal.upload", service.Info.StepUp);
        Assert.Equal(Op.Execute, service.Info.Op);
        Assert.False(service.Info.SpendsProof);                          // a confirmation of five minutes serves a whole upload
        Error? Check() => (Error?)typeof(AllowTerminalUpload).GetMethod("Validate", System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Instance)!.Invoke(service, [new None()]);   // the framework asks it before the proof
        var off = Check();
        Assert.NotNull(off);
        Assert.Equal(AllowTerminalUpload.Off, off!.Code);
        relay.UploadEnabled = true;
        Assert.Null(Check());
    }
}

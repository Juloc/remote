using Microsoft.Extensions.DependencyInjection;
using Npgsql;
using Remote.Integrations;
using Remote.Sessions;

namespace Remote.Tests.Engine.StreamTests;

/// <summary>The audit of the transfers (docs/PARITY-0.37.md): one line per transfer through the base's history, direction, connection, number of files, bytes and result; never a name, a path or a content.</summary>
public sealed class TransferAuditTests
{
    private static readonly Guid Conn = Guid.Parse("11111111-2222-3333-4444-555555555555");

    [Fact]
    public void The_detail_holds_words_and_numbers_only()
    {
        Assert.Equal($"conn={Conn} files=3 bytes=1234 via=clipboard result=ok", TransferAudit.Detail(new TransferRecord(TransferDirection.Up, Conn, 3, 1234, "ok")));
        Assert.Equal("conn=none files=0 bytes=0 via=sftp result=too_big", TransferAudit.Detail(new TransferRecord(TransferDirection.Down, Guid.Empty, -2, -9, "too_big", "sftp")));
    }

    [Fact]
    public void Refusals_are_written_once_and_then_at_most_once_a_minute_with_their_count()
    {
        var throttle = new RefusalThrottle(60_000);
        var refusal = new TransferRecord(TransferDirection.Up, Guid.Empty, 1, 5, "not_allowed");
        Assert.Equal(1, throttle.Take(refusal, 1_000)!.Count);
        Assert.Null(throttle.Take(refusal, 2_000));
        Assert.Null(throttle.Take(refusal, 30_000));
        var later = throttle.Take(refusal, 61_001)!;
        Assert.Equal(3, later.Count);
        Assert.EndsWith("result=not_allowed n=3", TransferAudit.Detail(later));
        Assert.Null(throttle.Take(refusal, 62_000));
    }

    [Fact]
    public void A_result_that_carries_a_name_or_a_path_is_cut_to_a_word()
    {
        var detail = TransferAudit.Detail(new TransferRecord(TransferDirection.Up, Conn, 1, 5, "failed secret-plan.docx"));
        Assert.DoesNotContain("secret", detail);
        Assert.DoesNotContain("docx", detail);
        Assert.EndsWith("via=clipboard result=failed", detail);
        Assert.Equal("remote.upload", TransferAudit.EventOf(TransferDirection.Up));
        Assert.Equal("remote.download", TransferAudit.EventOf(TransferDirection.Down));
    }

    [Fact]
    public async Task A_transfer_writes_one_line_into_the_history_of_the_account_without_a_table_of_its_own()
    {
        await using var kit = await AppKit.StartAsync(background: false);
        var (_, _) = await kit.AddPersonAsync("transfer-anna", "user");
        var audit = kit.App.Services.GetRequiredService<TransferAudit>();

        await audit.WriteAsync("transfer-anna", "192.0.2.7", new TransferRecord(TransferDirection.Down, Conn, 2, 4096, "ok"));

        await using var source = kit.App.Services.GetRequiredService<NpgsqlDataSource>().CreateCommand("select event, detail, ip from account_audit where user_name = 'transfer-anna' and event like 'remote.%'");
        await using var reader = await source.ExecuteReaderAsync();
        Assert.True(await reader.ReadAsync());
        Assert.Equal("remote.download", reader.GetString(0));
        Assert.Equal($"conn={Conn} files=2 bytes=4096 via=clipboard result=ok", reader.GetString(1));
        Assert.Equal("192.0.2.7", reader.GetString(2));
        Assert.False(await reader.ReadAsync());
    }
}

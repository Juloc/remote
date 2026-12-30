using System.Net;
using Microsoft.Extensions.DependencyInjection;
using Remote.Sessions;

namespace Remote.Tests.Sessions;

/// <summary>The transfers of a person whose access ends stop (C-32).</summary>
public sealed partial class FileCopyTests
{
    [Fact]
    public async Task A_running_copy_of_a_blocked_person_stops()
    {
        await using var w = await Start();
        w.DiskA.File("/home/t/f", [.. Enumerable.Repeat((byte)1, 5000)]);
        using var hold = new ManualResetEventSlim();
        w.DiskA.OnRead = () => hold.Wait(TimeSpan.FromSeconds(30));
        var started = await w.Copy("f", "in");
        Assert.Equal(HttpStatusCode.OK, started.Status);
        var job = w.Kit.App.Services.GetRequiredService<CopyJobs>().Find(w.Person, started.Body.GetProperty("id").GetGuid())!;

        await Blocking.BlockAsync(w.Kit, w.Person);
        hold.Set();

        await job.Done.WaitAsync(TimeSpan.FromSeconds(30));
        Assert.Equal("cancelled", job.State.State);
        Assert.Empty(w.DiskB.Under("/home/t/in"));
    }

    [Fact]
    public async Task A_running_download_of_a_blocked_person_is_cut()
    {
        await using var w = await Start();
        w.DiskA.File("/home/t/f", [.. Enumerable.Repeat((byte)1, 5000)]);
        using var hold = new ManualResetEventSlim();
        var reads = 0;
        w.DiskA.OnRead = () => { if (Interlocked.Increment(ref reads) > 1) hold.Wait(TimeSpan.FromSeconds(30)); };
        using var limit = new CancellationTokenSource(TimeSpan.FromSeconds(60));
        using var response = await w.Kit.Client.SendAsync(w.Kit.Get($"/api/remote/sftp/{w.From}?op=get&path=f", w.Token), HttpCompletionOption.ResponseHeadersRead, limit.Token);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);

        await Blocking.BlockAsync(w.Kit, w.Person);
        hold.Set();

        var got = 0;
        try
        {
            await using var body = await response.Content.ReadAsStreamAsync(limit.Token);
            var buffer = new byte[512];
            int n;
            while ((n = await body.ReadAsync(buffer, limit.Token)) > 0) got += n;
        }
        catch (Exception e) when (e is IOException or HttpRequestException or OperationCanceledException) { Assert.False(limit.IsCancellationRequested, "the download did not end"); }
        Assert.True(got < 5000, $"the whole file went out ({got} bytes)");
    }
}

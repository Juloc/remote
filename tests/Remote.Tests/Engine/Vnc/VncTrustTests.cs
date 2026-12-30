using Microsoft.Extensions.Logging.Abstractions;
using Remote.Tests.Engine.StreamTests;

namespace Remote.Tests.Engine.VncTests;

/// <summary>A VNC computer whose certificate was remembered is reached through TLS or not at all.</summary>
public sealed class VncTrustTests
{
    private const string Remembered = "SHA256:AA:BB:CC:DD";

    private static VncOptions Options(FakeVncServer server, CertificateTrust trust, string user = "") =>
        new() { Network = TestNetwork.Loose, Host = "127.0.0.1", Port = server.Port, Password = "secret12", UserName = user, CertificateCheck = trust.Check, ConnectTimeout = TimeSpan.FromSeconds(5) };

    private static CertificateTrust Trust(string? stored, List<string> saved) => new(stored, null, (fingerprint, _) => { saved.Add(fingerprint); return Task.CompletedTask; });

    [Theory]
    [InlineData(new byte[] { 2 }, new int[0], "")]              // the VNC password only
    [InlineData(new byte[] { 1 }, new int[0], "")]              // no sign-in at all
    [InlineData(new byte[] { 30, 2 }, new int[0], "anna")]      // the Mac sign-in
    [InlineData(new byte[] { 19, 2 }, new int[] { 258 }, "")]   // VeNCrypt without a certificate, with the password method beside it
    [InlineData(new byte[] { 19 }, new int[] { 258 }, "")]      // VeNCrypt without a certificate only
    public async Task Without_a_TLS_way_a_remembered_computer_gets_nothing(byte[] types, int[] subTypes, string user)
    {
        using var server = new FakeVncServer { Types = types, SubTypes = subTypes, User = "anna", Password = "secret12" };
        var saved = new List<string>();
        var trust = Trust(Remembered, saved);
        await using var stream = new ScreenStream(Options(server, trust, user), trust: trust);
        using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(15));

        var refused = await Assert.ThrowsAsync<RdpException>(() => stream.RunAsync(cts.Token));

        Assert.Contains("certificate", refused.Message);
        Assert.False(server.PasswordAccepted);
        Assert.Null(server.ApplePassword);
        Assert.False(server.Ready.IsCompletedSuccessfully);
        Assert.Empty(saved);
    }

    private sealed class Nothing : IRdpHandler
    {
        public void Updated(int x, int y, int width, int height) { }

        public void Resized(int width, int height) { }

        public void Cursor(int hotX, int hotY, int width, int height, ReadOnlySpan<byte> rgba) { }

        public void CursorHidden() { }

        public void CursorDefault() { }
    }

    [Fact]
    public async Task Forgetting_exactly_the_remembered_certificate_connects_without_TLS_and_takes_it_out_of_the_store()
    {
        Assert.SkipUnless(ScreenStream.IsAvailable, ScreenStream.UnavailableReason ?? "libopenh264 fehlt");
        using var server = new FakeVncServer { Types = [2] };
        var removed = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var trust = new CertificateTrust(Remembered, null, (_, _) => Task.CompletedTask, Remembered, _ => { removed.TrySetResult(); return Task.CompletedTask; });
        await using var stream = new ScreenStream(Options(server, trust), trust: trust);
        using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(15));

        var run = stream.RunAsync(cts.Token);

        await removed.Task.WaitAsync(TimeSpan.FromSeconds(10));
        Assert.True(server.PasswordAccepted);
        await cts.CancelAsync();
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => run);
    }

    [Fact]
    public async Task Forgetting_another_fingerprint_changes_nothing()
    {
        using var server = new FakeVncServer { Types = [2] };
        var trust = new CertificateTrust(Remembered, null, (_, _) => Task.CompletedTask, "SHA256:11:22", _ => throw new InvalidOperationException("not this one"));
        await using var stream = new ScreenStream(Options(server, trust), trust: trust);
        using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(15));

        await Assert.ThrowsAsync<RdpException>(() => stream.RunAsync(cts.Token));

        Assert.False(server.PasswordAccepted);
    }

    [Fact]
    public async Task A_remembered_computer_that_still_encrypts_is_reached_as_before()
    {
        using var certificate = FakeVncServer.NewCertificate();
        using var server = new FakeVncServer { Types = [2, 19], SubTypes = [261], Certificate = certificate };
        var saved = new List<string>();
        var trust = Trust(CertificateFingerprint.Of(certificate), saved);
        await using var client = new VncClient(Options(server, trust), new Nothing()) { RequireCertificate = true };
        using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(15));

        await client.ConnectAsync(cts.Token);

        Assert.Equal(19, client.SecurityType);
        Assert.True(server.PasswordAccepted);
    }

    [Fact]
    public async Task The_browser_hears_802_with_the_remembered_fingerprint()
    {
        Assert.SkipUnless(ScreenStream.IsAvailable, ScreenStream.UnavailableReason ?? "libopenh264 fehlt");
        using var server = new FakeVncServer { Types = [2] };
        var saved = new List<string>();
        var trust = Trust(Remembered, saved);
        using var relay = new ScreenRelay(NullLogger<ScreenRelay>.Instance);
        using var browser = new RelayBrowser();
        using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(20));

        var run = relay.RunAsync(browser.Server, ScreenTarget.ForVnc(Options(server, trust), "u:c:s1", trust: trust), _ => Task.FromResult(true), cts.Token, owner: Guid.NewGuid());
        var said = await browser.ErrorAsync(cts.Token);
        await run.WaitAsync(TimeSpan.FromSeconds(20));

        Assert.Equal((802, Remembered), said);
        Assert.False(server.PasswordAccepted);
    }
}

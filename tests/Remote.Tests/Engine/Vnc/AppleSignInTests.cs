using System.Numerics;
using System.Security.Cryptography;
using System.Text;
using Remote.Integrations.Display.Rdp;
using Remote.Integrations.Display.Vnc;
using static Remote.Tests.Engine.VncTests.FakeVncServer;

namespace Remote.Tests.Engine.VncTests;

/// <summary>The Mac sign-in (RFB security type 30, decision 37): the answer, what is refused, the choice of the type, the client against a small server.</summary>
public sealed class AppleSignInTests
{
    private static readonly BigInteger Prime = new(OakleyPrime, isUnsigned: true, isBigEndian: true);
    private static readonly byte[] ServerKey = Padded(BigInteger.ModPow(2, Number(128, 5, 3), Prime), 128);

    private static byte[] Pattern(int count, int step, int start) => [.. Enumerable.Range(0, count).Select(i => (byte)(i * step + start))];

    private static BigInteger Number(int count, int step, int start) => new(Pattern(count, step, start), isUnsigned: true, isBigEndian: true);

    // Computed apart from the code under test, with Python and the openssl command:
    //   p = int(<RFC 2409 group 2>, 16); g = 2
    //   server_secret = int.from_bytes(bytes((i*5+3) % 256 for i in range(128)), "big"); server_public = pow(g, server_secret, p)
    //   a = int.from_bytes(bytes((i*7+1) % 256 for i in range(128)), "big")
    //   key = hashlib.md5(pow(server_public, a, p).to_bytes(128, "big")).digest()
    //   block = bytearray((i*11+9) % 256 for i in range(128))
    //   block[0:5] = b"anna\0"; block[64:75] = "p\u00e4ss wort".encode() + b"\0"
    //   enc = subprocess.run(["openssl", "enc", "-aes-128-ecb", "-nopad", "-K", key.hex()], input=bytes(block), capture_output=True).stdout
    //   print((enc + pow(g, a, p).to_bytes(128, "big")).hex())
    private const string Expected =
        "637492CF7F84CAC43A49A0D50EB8AE713AF3061A4BFF9A2CF70A0055529E9EA72B85F0AA8110A0E92D4B7F39CFFE6571255D4420800D4462A1C080026EAE15FE" +
        "E6710B703D98BA6FD90D78B5B6A54CBA4D265588EE47B9AF4121934CCBC22390310925F4382F2CAD4D7E79CAA3DF45AB810BA93D701C90EC51C9F3C5D5AA0858" +
        "A74FE3E08B037B1092A6D49BD317C655031F1FDA379B8635C0E6ACA4B1A0A004400D716316DD9B9985E769FC77959795729D68B758AC353993AFCAD5268FB4F4" +
        "79243C687956566B5669F5E7715554619F12F246716435D46B451C6AF814C9A7F14E4D00753B77E94DE33CB0D195470943728F7C2A35218297EECF088019EC63";

    [Fact]
    public void The_answer_is_byte_for_byte_what_was_computed_apart()
    {
        var calls = 0;
        var answer = AppleSignIn.Answer(2, OakleyPrime, ServerKey, "anna", "p\u00e4ss wort", bytes =>
            (calls++ == 0 ? Pattern(bytes.Length, 7, 1) : Pattern(bytes.Length, 11, 9)).CopyTo(bytes, 0));
        Assert.Equal(Expected, Convert.ToHexString(answer));
    }

    [Theory]
    [InlineData("anna", "secret")]
    [InlineData("j\u00f6rg", "p\u00e4ssw\u00f6rd mit Umlauten")]
    [InlineData("u23456789012345678901234567890123456789012345678901234567890123", "p")]      // 63 bytes: just fits
    public void A_server_reads_name_and_password(string user, string password)
    {
        var first = AppleSignIn.Answer(2, OakleyPrime, ServerKey, user, password);
        var second = AppleSignIn.Answer(2, OakleyPrime, ServerKey, user, password);
        Assert.Equal(256, first.Length);
        Assert.Equal((user, password), OpenAppleAnswer(first, Number(128, 5, 3)));
        // the rest of the fields is noise and the key is new: other bytes every time
        Assert.NotEqual(first[..128], second[..128]);
        Assert.NotEqual(first[128..], second[128..]);
    }

    [Theory]
    [InlineData(63)]
    [InlineData(513)]
    [InlineData(0)]
    [InlineData(65535)]
    public void A_key_length_outside_64_to_512_bytes_is_refused(int bytes) => Assert.Throws<RdpException>(() => AppleSignIn.CheckKeyLength(bytes));

    [Theory]
    [InlineData(64)]
    [InlineData(512)]
    public void The_limits_of_the_key_length_are_taken(int bytes) => AppleSignIn.CheckKeyLength(bytes);

    [Fact]
    public void Numbers_that_make_no_safe_key_are_refused()
    {
        static void Refused(int generator, byte[] prime, byte[] key) => Assert.Throws<RdpException>(() => AppleSignIn.Answer(generator, prime, key, "a", "b"));
        var even = (byte[])OakleyPrime.Clone();
        even[^1] = 0xFE;
        byte[] shortTop = [0, .. OakleyPrime[1..]];

        Refused(0, OakleyPrime, ServerKey);
        Refused(1, OakleyPrime, ServerKey);
        Refused(2, even, ServerKey);
        Refused(2, shortTop, ServerKey);
        Refused(2, OakleyPrime, new byte[128]);                              // 0
        Refused(2, OakleyPrime, Padded(1, 128));
        Refused(2, OakleyPrime, Padded(Prime - 1, 128));
        Refused(2, OakleyPrime, Padded(Prime, 128));
        Refused(2, OakleyPrime, [.. Enumerable.Repeat((byte)0xFF, 128)]);    // larger than the prime
        Refused(2, OakleyPrime, ServerKey[1..]);                             // not as long as the prime
    }

    [Theory]
    [InlineData("u234567890123456789012345678901234567890123456789012345678901234", "pw-zebra")]                // 64 bytes of name
    [InlineData("anna", "zebra-\u00e4\u00e4\u00e4\u00e4\u00e4\u00e4\u00e4\u00e4\u00e4\u00e4\u00e4\u00e4\u00e4\u00e4\u00e4\u00e4\u00e4\u00e4\u00e4\u00e4\u00e4\u00e4\u00e4\u00e4\u00e4\u00e4\u00e4\u00e4\u00e4")]   // 35 characters, 64 bytes
    public void A_name_or_password_that_does_not_fit_is_refused_not_cut_and_not_repeated(string user, string password)
    {
        var error = Assert.Throws<RdpException>(() => AppleSignIn.Answer(2, OakleyPrime, ServerKey, user, password));
        Assert.Contains("at most 63 bytes", error.Message);
        Assert.DoesNotContain("zebra", error.ToString());
        Assert.DoesNotContain("u2345", error.ToString());
    }

    [Theory]
    // offered, password, user name, expected type
    [InlineData(new byte[] { 30, 2 }, true, true, 30)]
    [InlineData(new byte[] { 2, 30 }, true, true, 30)]
    [InlineData(new byte[] { 30, 2 }, true, false, 2)]
    [InlineData(new byte[] { 30, 19, 2 }, true, true, 19)]          // VeNCrypt with a certificate stays first
    [InlineData(new byte[] { 30, 1 }, true, true, 30)]
    [InlineData(new byte[] { 30, 1 }, false, false, 1)]
    [InlineData(new byte[] { 2 }, true, true, 2)]
    public void The_type_is_chosen_by_what_the_user_gave(byte[] offered, bool hasPassword, bool hasUser, int expected)
    {
        Assert.Equal(expected, VncClient.ChooseSecurity(offered, hasPassword, false, hasUser));
    }

    [Theory]
    // offered, password, user name, whether the user name is asked for too
    [InlineData(new byte[] { 30 }, true, false, true)]
    [InlineData(new byte[] { 30 }, false, false, true)]
    [InlineData(new byte[] { 30 }, false, true, true)]
    [InlineData(new byte[] { 30, 2 }, false, true, true)]
    [InlineData(new byte[] { 30, 2 }, false, false, false)]
    public void What_is_missing_is_asked_for(byte[] offered, bool hasPassword, bool hasUser, bool name)
    {
        var error = Assert.Throws<RdpException>(() => VncClient.ChooseSecurity(offered, hasPassword, false, hasUser));
        Assert.True(error.IsCredentialsMissing);
        Assert.Equal(name, error.IsUserNameSignIn);
    }

    private static VncClient Client(FakeVncServer server, string user, string password) =>
        new(new VncOptions { Network = TestNetwork.Loose, Host = "127.0.0.1", Port = server.Port, UserName = user, Password = password, ConnectTimeout = TimeSpan.FromSeconds(30) }, new NoHandler());

    [Theory]
    [InlineData("RFB 003.889\n")]       // what a Mac says
    [InlineData("RFB 003.008\n")]
    [InlineData("RFB 003.007\n")]
    [InlineData("RFB 003.003\n")]
    public async Task The_client_signs_in_and_gets_the_first_picture(string banner)
    {
        using var server = new FakeVncServer { Banner = banner, Types = [30, 2], Password = "pw-mac", Width = 4, Height = 2 };
        using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(30));
        await using var client = Client(server, "anna", "pw-mac");
        await client.ConnectAsync(cts.Token);
        await server.Ready;
        Assert.Equal(30, client.SecurityType);
        Assert.Equal(("anna", "pw-mac"), (server.AppleUser, server.ApplePassword));

        var run = client.RunAsync(cts.Token);
        await server.WaitForAsync(m => m[0] == 3);
        server.Send(Update(Rect(0, 0, 1, 1, 0, Pixel(1, 2, 3))));
        var until = DateTime.UtcNow.AddSeconds(20);
        while (Volatile.Read(ref client.Framebuffer[2]) != 3 && DateTime.UtcNow < until) await Task.Delay(10);
        Assert.Equal([1, 2, 3], client.Framebuffer[..3]);
        cts.Cancel();
    }

    [Theory]
    [InlineData("RFB 003.008\n")]
    [InlineData("RFB 003.007\n")]
    public async Task A_wrong_password_is_a_refused_sign_in_with_a_user_name(string banner)
    {
        using var server = new FakeVncServer { Banner = banner, Types = [30], Password = "right" };
        await using var client = Client(server, "anna", "wrong-zebra");
        var error = await Assert.ThrowsAsync<RdpException>(() => client.ConnectAsync(CancellationToken.None));
        Assert.True(error.IsLogonFailure);
        Assert.True(error.IsUserNameSignIn);
        Assert.False(error.IsCredentialsMissing);
        Assert.DoesNotContain("VNC password", error.Message);
        Assert.DoesNotContain("zebra", error.ToString());
    }

    [Fact]
    public async Task A_server_with_only_the_mac_sign_in_asks_for_the_user_name()
    {
        using var server = new FakeVncServer { Types = [30] };
        await using var client = Client(server, "", "secret12");
        var error = await Assert.ThrowsAsync<RdpException>(() => client.ConnectAsync(CancellationToken.None));
        Assert.True(error.IsCredentialsMissing);
        Assert.True(error.IsUserNameSignIn);
        Assert.Contains("user name and a password", error.Message);
    }

    private sealed class NoHandler : IScreenHandler
    {
        public void Updated(int x, int y, int width, int height) { }
        public void Resized(int width, int height) { }
        public void Cursor(int hotX, int hotY, int width, int height, ReadOnlySpan<byte> rgba) { }
        public void CursorHidden() { }
        public void CursorDefault() { }
    }
}

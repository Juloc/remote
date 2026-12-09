using System.Security.Cryptography;
using System.Text;
using Renci.SshNet;
using Remote.Integrations.Ssh;

namespace Remote.Tests.Engine.Terminal;

/// <summary>The login of an SSH session with a private key: which methods are built, in which order, and that nothing secret leaks. A throwaway key made here, no network.</summary>
public sealed class SshKeyAuthTests
{
    private static SshConnectOptions Options(string password, string key = "", string passphrase = "")
        => new("host.invalid", 22, "tester", password, 80, 24) { PrivateKey = key, Passphrase = passphrase };

    private static string PlainKey()
    {
        using var rsa = RSA.Create(2048);
        return rsa.ExportRSAPrivateKeyPem();
    }

    /// <summary>The traditional encrypted PEM (DEK-Info AES-128-CBC), what an old ssh-keygen writes.</summary>
    private static string EncryptedKey(string passphrase)
    {
        using var rsa = RSA.Create(2048);
        var der = rsa.ExportRSAPrivateKey();
        var iv = RandomNumberGenerator.GetBytes(16);
        var key = MD5.HashData(Encoding.UTF8.GetBytes(passphrase).Concat(iv.Take(8)).ToArray());
        var body = EncryptWith(key, iv, der);
        var b64 = Convert.ToBase64String(body, Base64FormattingOptions.InsertLineBreaks);
        return $"-----BEGIN RSA PRIVATE KEY-----\nProc-Type: 4,ENCRYPTED\nDEK-Info: AES-128-CBC,{Convert.ToHexString(iv)}\n\n{b64}\n-----END RSA PRIVATE KEY-----\n";
    }

    private static byte[] EncryptWith(byte[] key, byte[] iv, byte[] data)
    {
        using var aes = Aes.Create();
        aes.Key = key;
        return aes.EncryptCbc(data, iv, PaddingMode.PKCS7);
    }

    [Fact]
    public void Password_only_builds_password_and_keyboard_interactive()
    {
        var m = SshNetSession.BuildAuthMethods(Options("pw"));
        Assert.Collection(m, a => Assert.IsType<PasswordAuthenticationMethod>(a), a => Assert.IsType<KeyboardInteractiveAuthenticationMethod>(a));
    }

    [Fact]
    public void A_key_alone_builds_only_the_key_method()
    {
        var m = SshNetSession.BuildAuthMethods(Options("", PlainKey()));
        var one = Assert.Single(m);
        Assert.IsType<PrivateKeyAuthenticationMethod>(one);
        Assert.Equal("tester", one.Username);
    }

    [Fact]
    public void Key_and_password_try_the_key_first()
    {
        var m = SshNetSession.BuildAuthMethods(Options("pw", PlainKey()));
        Assert.Equal(3, m.Length);
        Assert.IsType<PrivateKeyAuthenticationMethod>(m[0]);
        Assert.IsType<PasswordAuthenticationMethod>(m[1]);
    }

    [Fact]
    public void An_encrypted_key_opens_with_its_passphrase_only()
    {
        var pem = EncryptedKey("correct horse");
        Assert.IsType<PrivateKeyAuthenticationMethod>(Assert.Single(SshNetSession.BuildAuthMethods(Options("", pem, "correct horse"))));
        var e = Assert.Throws<SshException>(() => SshNetSession.BuildAuthMethods(Options("", pem, "wrong")));
        Assert.Equal(SshFailure.LogonFailed, e.Failure);
        Assert.Throws<SshException>(() => SshNetSession.BuildAuthMethods(Options("", pem)));
    }

    [Fact]
    public void A_broken_key_fails_without_naming_key_or_passphrase()
    {
        var e = Assert.Throws<SshException>(() => SshNetSession.BuildAuthMethods(Options("", "-----BEGIN RSA PRIVATE KEY-----\nSECRETBITS\n-----END RSA PRIVATE KEY-----", "phrase-xyz")));
        Assert.Equal(SshFailure.LogonFailed, e.Failure);
        Assert.DoesNotContain("SECRETBITS", e.ToString());
        Assert.DoesNotContain("phrase-xyz", e.ToString());
    }

    [Fact]
    public void The_options_never_print_their_secrets()
    {
        var text = Options("pw-secret-1", "KEY-secret-2", "pass-secret-3").ToString();
        Assert.DoesNotContain("secret", text);
        Assert.Contains("tester", text);
    }
}

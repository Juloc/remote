using Remote.Connections;
using Remote.Integrations.Ssh;

namespace Remote.Tests.Connections;

/// <summary>
/// The rule for a trusted fingerprint takes the form the terminal stores a host key in (algorithm, blank, fingerprint). It refused the blank, so the
/// terminal's first-use key was never saved: every connect asked again and the file panel always said the key was not the saved one.
/// </summary>
public sealed class FingerprintRuleTests
{
    [Fact]
    public void A_host_key_as_the_terminal_stores_it_is_a_valid_trust()
    {
        var id = new SshHostKey("ssh-ed25519", "SHA256:" + new string('A', 43)).Id;
        Assert.Null(new TrustInput(Guid.NewGuid(), id).Check());
        Assert.Matches(ConnectionRules.Fingerprint(), id);
    }

    [Theory]
    [InlineData("SHA256:abc+/=")]
    [InlineData("AB:CD:EF")]
    [InlineData("rsa-sha2-512 SHA256:abc")]
    public void Printable_fingerprints_pass(string text) => Assert.Matches(ConnectionRules.Fingerprint(), text);

    [Theory]
    [InlineData("")]
    [InlineData("a  b")]
    [InlineData("a b c")]
    [InlineData(" a")]
    [InlineData("a ")]
    [InlineData("a\nb")]
    [InlineData("a<b")]
    public void Blanks_beyond_one_and_other_signs_are_refused(string text) => Assert.DoesNotMatch(ConnectionRules.Fingerprint(), text);

    [Fact]
    public void More_than_200_signs_are_refused()
    {
        Assert.Matches(ConnectionRules.Fingerprint(), new string('a', 100) + " " + new string('b', 99));
        Assert.DoesNotMatch(ConnectionRules.Fingerprint(), new string('a', 100) + " " + new string('b', 100));
    }
}

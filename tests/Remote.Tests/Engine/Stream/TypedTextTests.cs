using Remote.Integrations.Display.Rdp;
using Remote.Integrations.Display.Vnc;

namespace Remote.Tests.Engine.StreamTests;

/// <summary>
/// A password from the vault is typed into the session as the characters themselves, never as keys of the server's layout: on a German layout "^" and "´" are dead keys and "^4" would arrive as "⁴".
/// RDP gets one Unicode keyboard event per UTF-16 unit (it carries no key, so no dead key waits for the next letter), VNC the keysym of the character. The browser side is tests/frontend/vault/type.test.mjs.
/// </summary>
public sealed class TypedTextTests
{
    private const string Text = "^4´`~äÖß€";

    [Fact]
    public void RDP_fast_path_sends_a_Unicode_event_pair_per_character_and_no_scancode()
    {
        foreach (var unit in Text)
        {
            var down = RdpClient.UnicodeEvent(unit, up: false, fastPath: true);
            var up = RdpClient.UnicodeEvent(unit, up: true, fastPath: true);
            // 1 event, length 5, then the event: code 4 (Unicode) in the top three bits, release in the lowest flag bit, the unit as 16 bits little endian
            Assert.Equal([0x04, 0x05, 0x80, (byte)(unit & 0xFF), (byte)(unit >> 8)], down);
            Assert.Equal([0x04, 0x05, 0x81, (byte)(unit & 0xFF), (byte)(unit >> 8)], up);
        }

        Assert.Equal([0x04, 0x05, 0x80, 0x5E, 0x00], RdpClient.UnicodeEvent('^', up: false, fastPath: true));
        Assert.Equal([0x04, 0x05, 0x80, 0xB4, 0x00], RdpClient.UnicodeEvent('´', up: false, fastPath: true));
        Assert.Equal([0x04, 0x05, 0x80, 0xAC, 0x20], RdpClient.UnicodeEvent('€', up: false, fastPath: true));
    }

    [Fact]
    public void RDP_classic_input_sends_the_same_Unicode_event()
    {
        // the count 1, a zero, the time stamp (4 zero bytes), then message type 5 (Unicode), flags (0x8000 = release), the unit, padding
        Assert.Equal([0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x05, 0x00, 0x00, 0x00, 0x5E, 0x00, 0x00, 0x00], RdpClient.UnicodeEvent('^', up: false, fastPath: false));
        Assert.Equal([0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x05, 0x00, 0x00, 0x80, 0xDF, 0x00, 0x00, 0x00], RdpClient.UnicodeEvent('ß', up: true, fastPath: false));
    }

    [Fact]
    public void VNC_gets_the_keysym_of_the_character_Latin1_as_it_is_and_the_rest_with_the_Unicode_prefix()
    {
        var keysyms = Text.Select(c => VncKeys.FromCodePoint(c)).ToArray();
        Assert.Equal([0x5Eu, 0x34u, 0xB4u, 0x60u, 0x7Eu, 0xE4u, 0xD6u, 0xDFu, 0x010020ACu], keysyms);
    }
}

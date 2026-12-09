namespace Remote.Sessions;

/// <summary>
/// The keyboard layouts a desktop connection may report to the target (moved from JulOS). The code is the stored value; with it go the layout id of Windows (what the RDP server takes for the keys of the session)
/// and the way the browser chooses keys for chords such as Ctrl+C ("de" is the German layout with umlauts through their keys, "qwertz", "qwerty", "azerty" the place of the letters; characters otherwise go as Unicode).
/// </summary>
public static class KeyboardLayouts
{
    public const string Default = "de";

    private static readonly Dictionary<string, (uint WindowsId, string Client)> Known = new(StringComparer.Ordinal)
    {
        ["de"] = (0x0407, "de"),
        ["de-at"] = (0x0C07, "de"),
        ["de-ch"] = (0x0807, "qwertz"),
        ["en-us"] = (0x0409, "qwerty"),
        ["en-gb"] = (0x0809, "qwerty"),
        ["fr"] = (0x040C, "azerty"),
        ["es"] = (0x040A, "qwerty"),
        ["it"] = (0x0410, "qwerty"),
    };

    /// <summary>The layout id of Windows for RDP; an unknown code (from a later version) is German.</summary>
    public static uint WindowsId(string? code) => code is not null && Known.TryGetValue(code, out var k) ? k.WindowsId : Known[Default].WindowsId;

    /// <summary>How the browser chooses keys: "de", "qwertz", "qwerty" or "azerty".</summary>
    public static string ClientKey(string? code) => code is not null && Known.TryGetValue(code, out var k) ? k.Client : Known[Default].Client;
}

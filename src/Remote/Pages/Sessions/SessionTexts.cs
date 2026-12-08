using System.Collections.Concurrent;
using Base.Ui;

namespace Remote.Sessions;

/// <summary>
/// The texts of the session scripts (I18N-01): one hidden element, <c>#rs-texts</c>, with every text a script shows as a <c>data-t-…</c> attribute, in the language of the person; nothing is fetched and no text lives in a script.
/// The texts are those of the keys <c>rs.js.*</c> and <c>rs.o.*</c> (the words of the engine's screens, moved from JulOS) and the failure texts <c>err.*</c>, which a script reads as <c>rs.err.*</c>. The attribute name is the key with dots and
/// underscores made dashes (what <c>i18n.js</c> reads back).
/// </summary>
public sealed class SessionTexts : IComponent
{
    private static readonly ConcurrentDictionary<string, Attr> Names = new(StringComparer.Ordinal);

    /// <summary>The attribute that carries the text of <paramref name="key"/>, or null when a script does not read the key.</summary>
    internal static string? AttributeOf(string key)
    {
        var name = key.StartsWith("err.", StringComparison.Ordinal) ? "rs." + key : key;
        if (!name.StartsWith("rs.js.", StringComparison.Ordinal) && !name.StartsWith("rs.o.", StringComparison.Ordinal) && !name.StartsWith("rs.err.", StringComparison.Ordinal)) return null;
        return "t-" + name.Replace('.', '-').Replace('_', '-');
    }

    public void Write(ref Html h)
    {
        h.Open(Tag.Div); h.Set(Attr.Id, "rs-texts"); h.Flag(Attr.Hidden);
        foreach (var key in h.Texts.Keys)
        {
            if (AttributeOf(key) is not { } name) continue;
            h.AttrT(Names.GetOrAdd(name, Attr.Data(name)), key);
        }
        h.Close(Tag.Div);
    }
}

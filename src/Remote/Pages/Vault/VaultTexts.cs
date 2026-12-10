using System.Collections.Concurrent;
using Base.Ui;

namespace Remote.Vault;

/// <summary>
/// The texts of the vault's scripts (I18N-01), the way <c>SessionTexts</c> does it: one hidden element, <c>#vt-texts</c>, with every text of the keys <c>vt.*</c> as a <c>data-t-…</c> attribute, in the language of the person. Nothing is fetched and no text lives in a script.
/// The attribute name is the key with dots and underscores made dashes (what <c>vault-i18n.js</c> reads back); <c>vt.err.&lt;code&gt;</c> are the texts of the codes of the modules (<c>vault.&lt;code&gt;</c>).
/// </summary>
public sealed class VaultTexts : IComponent
{
    private static readonly ConcurrentDictionary<string, Attr> Names = new(StringComparer.Ordinal);

    public void Write(ref Html h)
    {
        h.Open(Tag.Div); h.Set(Attr.Id, "vt-texts"); h.Flag(Attr.Hidden);
        foreach (var key in h.Texts.Keys)
        {
            if (!key.StartsWith("vt.", StringComparison.Ordinal)) continue;
            var name = "t-" + key.Replace('.', '-').Replace('_', '-');
            h.AttrT(Names.GetOrAdd(name, Attr.Data(name)), key);
        }
        h.Close(Tag.Div);
    }
}

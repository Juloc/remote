using Base.Ui;

namespace Remote.Connections;

/// <summary>
/// The own icon of a connection: a row of round buttons, each a radio of the form (so it posts without script), the first one "the icon of the kind". Stopgap: the base's <c>MarkChoice</c> offers symbols only together with
/// a colour, and a connection has no colour; it uses the base's own classes (<c>swatches</c>, <c>swatch-pick</c>) and goes when the base has a symbol choice alone. Every name must be in the icon sprite.
/// </summary>
internal sealed class IconChoice(string name, string labelKey, FormState state, IReadOnlyList<string> symbols, string start) : IComponent
{
    public void Write(ref Html h)
    {
        foreach (var s in symbols) IconSprite.Require(s);
        var shown = state.ValueIn(h.FormId, name, start);
        var error = state.Error(name);
        h.Open(Tag.Div); h.Class("field"u8); if (error is not null) h.Class("invalid"u8);
        h.Open(Tag.Span); h.Class("field-label"u8); h.T(labelKey); h.Close(Tag.Span);
        h.Open(Tag.Div); h.Class("swatches"u8); h.Set(Attr.Role, "radiogroup"); h.AttrT(Attr.AriaLabel, labelKey);
        One(ref h, "", shown.Length == 0);
        foreach (var s in symbols) One(ref h, s, shown == s);
        h.Close(Tag.Div);
        if (error is not null)
        {
            h.Open(Tag.P); h.Class("field-error"u8); Icon.Write(ref h, Ic.Alert); h.Open(Tag.Span); h.T("form.error.invalid"); h.Close(Tag.Span); h.Close(Tag.P);
        }
        h.Close(Tag.Div);
    }

    private void One(ref Html h, string value, bool on)
    {
        h.Open(Tag.Label); h.Class("swatch-pick"u8);
        h.Open(Tag.Input); h.Set(Attr.Type, "radio"); h.Set(Attr.NameOf, name); h.Set(Attr.Value, value);
        if (value.Length == 0) h.AttrT(Attr.AriaLabel, "rs.f.icon_kind"); else h.Set(Attr.AriaLabel, value);
        if (on) h.Flag(Attr.Checked);
        h.Open(Tag.Span); h.Class("swatch-dot"u8); h.Class(value.Length == 0 ? "none"u8 : "swatch-symbol"u8);
        if (value.Length > 0) Icon.Write(ref h, value);
        h.Close(Tag.Span);
        h.Close(Tag.Label);
    }
}

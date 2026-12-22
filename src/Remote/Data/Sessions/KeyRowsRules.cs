using System.Text;
using System.Text.Json;
using Base.Core;

namespace Remote.Sessions;

/// <summary>
/// What a person's key rows may be (the shape <c>normalizeRows</c> of key-rows.js takes, docs/DECISIONS.md 35): rows with an id and keys, among them the fixed bar and the grid <c>keys</c>. Only the known fields, bounded in number and length;
/// the editor's own limits (label 24, value 200) are below these. The answer never repeats a value.
/// </summary>
public static class KeyRowsRules
{
    public const int MaxBytes = 32 * 1024, MaxRows = 8, MaxKeys = 200, MaxLabel = 64, MaxValue = 400, MaxName = 64;

    private static readonly Error Wrong = Error.Invalid("keyrows.invalid", "These are not key rows.");
    private static readonly Error Large = Error.Invalid("keyrows.too_large", "The key rows are too large.");

    public static Error? Check(JsonElement value)
    {
        if (value.ValueKind != JsonValueKind.Array) return Wrong;
        if (Encoding.UTF8.GetByteCount(value.GetRawText()) > MaxBytes) return Large;
        if (value.GetArrayLength() > MaxRows) return Wrong;
        try { return Rows(value) ? null : Wrong; }
        catch (InvalidOperationException) { return Wrong; }        // a half surrogate pair is no text
    }

    private static bool Rows(JsonElement rows)
    {
        var ids = new HashSet<string>(StringComparer.Ordinal);
        var fixedRow = false;
        foreach (var row in rows.EnumerateArray())
        {
            if (row.ValueKind != JsonValueKind.Object) return false;
            string? id = null;
            var keys = false;
            var seen = new HashSet<string>(StringComparer.Ordinal);
            foreach (var p in row.EnumerateObject())
            {
                if (!seen.Add(p.Name)) return false;
                switch (p.Name)
                {
                    case "id": if (!Text(p.Value, MaxName)) return false; id = p.Value.GetString(); break;
                    case "title": if (!Text(p.Value, MaxName)) return false; break;
                    case "fixed":
                        if (p.Value.ValueKind is not (JsonValueKind.True or JsonValueKind.False)) return false;
                        fixedRow |= p.Value.ValueKind == JsonValueKind.True;
                        break;
                    case "items":
                        if (p.Value.ValueKind != JsonValueKind.Array || p.Value.GetArrayLength() > MaxKeys || !p.Value.EnumerateArray().All(Key)) return false;
                        keys = true;
                        break;
                    default: return false;
                }
            }
            if (string.IsNullOrEmpty(id) || !keys || !ids.Add(id)) return false;
        }
        return fixedRow && ids.Contains("keys");
    }

    private static bool Key(JsonElement key)
    {
        if (key.ValueKind != JsonValueKind.Object) return false;
        bool label = false, type = false, value = false;
        var seen = new HashSet<string>(StringComparer.Ordinal);
        foreach (var p in key.EnumerateObject())
        {
            if (!seen.Add(p.Name)) return false;
            switch (p.Name)
            {
                case "label": if (!Text(p.Value, MaxLabel)) return false; label = true; break;
                case "value": if (!Text(p.Value, MaxValue)) return false; value = true; break;
                case "type": if (!Text(p.Value, MaxName) || p.Value.GetString() is not ("chord" or "seq" or "text" or "mod" or "action")) return false; type = true; break;
                case "scope" or "icon" or "conn": if (!Text(p.Value, MaxName)) return false; break;
                default: return false;
            }
        }
        return label && type && value;
    }

    // no control characters: the editor takes none, and the database cannot keep a zero character
    private static bool Text(JsonElement e, int max) => e.ValueKind == JsonValueKind.String && e.GetString() is { } s && s.Length <= max && !s.Any(char.IsControl);
}

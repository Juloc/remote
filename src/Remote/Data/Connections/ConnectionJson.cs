using System.Text.Json.Nodes;

namespace Remote.Connections;

/// <summary>
/// The vault entry of a connection: key <c>conn.&lt;id&gt;</c>, a JSON object with the field <c>v</c> (the schema version, 1). The reading never throws: an entry that is not a version this app knows, or is damaged, is not a connection (null), and the
/// caller leaves it as it is. Fields a newer version added are not read; an app that writes over such an entry would lose them, so a save of an unreadable entry is refused instead (<c>connections.unreadable</c>).
/// </summary>
public static class ConnectionJson
{
    public const int Version = 1;
    public const string KeyPrefix = "conn.";

    public static string KeyOf(Guid id) => KeyPrefix + id.ToString("D");

    /// <summary>The id a key names, or null when the key is not <c>conn.&lt;uuid&gt;</c>.</summary>
    public static Guid? IdOf(string key) => key.StartsWith(KeyPrefix, StringComparison.Ordinal) && Guid.TryParseExact(key[KeyPrefix.Length..], "D", out var id) ? id : null;

    public static JsonObject Write(StoredConnection stored)
    {
        var c = stored.Connection;
        var s = stored.Secret;
        var doc = new JsonObject
        {
            ["v"] = Version,
            ["name"] = c.Name, ["kind"] = c.Kind, ["hostId"] = c.HostId?.ToString("D"), ["address"] = c.Address, ["port"] = c.Port, ["user"] = c.User,
            ["domain"] = c.Domain, ["notes"] = c.Notes, ["layout"] = c.Layout, ["resolution"] = c.Resolution,
            ["driveShare"] = c.DriveShare, ["driveWrite"] = c.DriveWrite, ["sound"] = c.Sound, ["performance"] = c.Performance,
            ["ssh"] = new JsonObject { ["program"] = c.Program, ["workDir"] = c.WorkDir, ["keepAlive"] = c.KeepAlive, ["command"] = c.Command },
            ["askEachTime"] = c.AskEachTime,
            ["secret"] = new JsonObject { ["password"] = s.Password, ["privateKey"] = s.PrivateKey, ["passphrase"] = s.Passphrase },
            ["trust"] = new JsonObject { ["hostKey"] = c.HostKey, ["cert"] = c.CertFingerprint },
        };
        // additive (v stays 1): an entry without it is as valid as before, and a version of the app that does not know it leaves it out of what it reads
        if (!string.IsNullOrEmpty(c.VaultItem)) doc["vaultItem"] = c.VaultItem;
        if (c.Folder.Length > 0) doc["folder"] = c.Folder;
        if (c.Icon.Length > 0) doc["icon"] = c.Icon;
        if (c.Position is { } position) doc["position"] = position;
        if (c.Colour.Length > 0) doc["colour"] = c.Colour;
        if (c.Label.Length > 0) doc["label"] = c.Label;
        return doc;
    }

    public static StoredConnection? Read(Guid id, JsonNode? node)
    {
        try
        {
            if (node is not JsonObject o || o["v"] is not JsonValue v || !v.TryGetValue<int>(out var version) || version != Version) return null;
            var ssh = o["ssh"] as JsonObject;
            var secret = o["secret"] as JsonObject;
            var trust = o["trust"] as JsonObject;
            var kind = Text(o["kind"]);
            if (!ConnectionKinds.All.Contains(kind) || Text(o["name"]).Length == 0) return null;
            var password = Text(secret?["password"]);
            var key = Text(secret?["privateKey"]);
            var connection = new Connection(
                id, Text(o["name"]), kind, Guid.TryParse(Text(o["hostId"]), out var host) ? host : null, Text(o["address"]), Int(o["port"], ConnectionKinds.DefaultPort(kind)), Text(o["user"]),
                Text(o["domain"]), Text(o["notes"]), Text(o["layout"], ConnectionRules.DefaultLayout), Text(o["resolution"]),
                Bool(o["driveShare"]), Bool(o["driveWrite"]), Bool(o["sound"], true), Bool(o["performance"]),
                Text(ssh?["program"], "shell"), Text(ssh?["workDir"]), Bool(ssh?["keepAlive"]), Text(ssh?["command"]),
                Bool(o["askEachTime"]), password.Length > 0, key.Length > 0, Null(trust?["hostKey"]), Null(trust?["cert"]), ConnectionRules.VaultItemId(Null(o["vaultItem"])), Text(o["folder"]), ConnectionRules.IconOf(Text(o["icon"])), PositionOf(o["position"]), ConnectionRules.ColourOf(Text(o["colour"])), ConnectionRules.LabelOf(Text(o["label"])));
            return new StoredConnection(connection, new ConnectionSecret(password, key, Text(secret?["passphrase"])));
        }
        catch (InvalidOperationException) { return null; }
        catch (FormatException) { return null; }
    }

    private static int? PositionOf(JsonNode? n) => n is JsonValue v && v.TryGetValue<int>(out var i) && i is >= 1 and <= ConnectionRules.MaxPosition ? i : null;
    private static string Text(JsonNode? n, string fallback = "") => n is JsonValue v && v.TryGetValue<string>(out var s) ? s : fallback;
    private static string? Null(JsonNode? n) => Text(n) is { Length: > 0 } s ? s : null;
    private static bool Bool(JsonNode? n, bool fallback = false) => n is JsonValue v && v.TryGetValue<bool>(out var b) ? b : fallback;
    private static int Int(JsonNode? n, int fallback) => n is JsonValue v && v.TryGetValue<int>(out var i) ? i : fallback;
}

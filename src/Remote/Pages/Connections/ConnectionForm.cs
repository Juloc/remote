using System.Globalization;
using Base.Core;
using Base.Ui;
using Remote.Integrations.JulOs;
using Remote.Integrations.Ssh;

namespace Remote.Connections;

/// <summary>
/// The form of a connection, shared by the page of a new one and the page of an existing one: the fields of <see cref="ConnectionInput"/> that are needed before connecting (decision 22: sound, speed over looks and resolution are fields again; the session menu writes the same stored values). A
/// new connection is one form with the kind as its first field (decision 18): the fields of a kind stand in a group of their own, which a script shows only for the chosen kind; without script every group shows and its heading names its kind (PAGE-01).
/// A change has the kind it was made with and shows only that kind's groups. A secret field is a password field that is never filled back (a stored one is a word beside it); empty keeps what is stored.
/// </summary>
internal static class ConnectionForm
{
    private static readonly Choice[] Programs = [new("shell", "rs.prog.shell"), new("claude", "rs.prog.claude"), new("codex", "rs.prog.codex"), new("custom", "rs.prog.custom")];

    public static string Kind(string? text) => text is not null && ConnectionKinds.All.Contains(text) ? text : "";

    /// <summary>
    /// The kind of a new connection (decision 18): a form posted back carries the kind the person chose (the form wins, so a wrong input shows the same form with the same kind), else <c>?kind=</c> preselects it, else RDP.
    /// </summary>
    public static string KindOf(string? query, FormData form)
    {
        var posted = Kind(form.Get("kind"));
        return posted.Length > 0 ? posted : Kind(query).Length > 0 ? Kind(query) : ConnectionKinds.Rdp;
    }

    /// <summary>The folder: the typed text, else the existing folder picked from the list (the pick works without script; script copies it into the field).</summary>
    public static string? FolderOf(FormData form) => form.Get("folder").Trim().Length > 0 ? form.Get("folder") : null;

    /// <summary>The folders in use, once each, in the order the list shows them: the suggestions of the folder field.</summary>
    public static IReadOnlyList<string> FoldersOf(IEnumerable<ConnectionRow> rows) =>
        [.. rows.Select(r => r.Connection.Folder).Where(f => f.Length > 0).Distinct(StringComparer.CurrentCultureIgnoreCase).Order(StringComparer.CurrentCultureIgnoreCase)];

    /// <summary>The position: empty is none; a text that is not a number is told as wrong (0 fails the range check of the input).</summary>
    public static int? PositionOf(FormData form) => form.Get("position").Trim() is { Length: > 0 } text ? (int.TryParse(text, NumberStyles.None, CultureInfo.InvariantCulture, out var p) ? p : 0) : null;

    /// <summary>The programs a terminal connection can be made for in one step (the menu entries "New Claude connection" and "New Codex connection").</summary>
    public static readonly string[] QuickPrograms = ["claude", "codex"];

    /// <summary>
    /// The new connection that "New Claude connection" / "New Codex connection" starts from a terminal connection: the same machine, address, port, user, working folder and folder, the program, the name "name · Claude", and none of the login (the person types
    /// one or ticks "ask each time"), none of the trust and none of the place. Null when the source is no terminal or the program is not one of <see cref="QuickPrograms"/>.
    /// </summary>
    public static Connection? Prefill(Connection source, string? program)
    {
        if (source.Kind != ConnectionKinds.Ssh || program is null || !QuickPrograms.Contains(program)) return null;
        var word = program == "claude" ? "Claude" : "Codex";
        var suffix = " \u00b7 " + word;
        var name = (source.Name.Length + suffix.Length > ConnectionRules.MaxName ? source.Name[..(ConnectionRules.MaxName - suffix.Length)] : source.Name) + suffix;
        return source with
        {
            Id = Guid.Empty, Name = name, Program = program, Command = "", Icon = "bot", Position = null, Notes = "", VaultItem = null,
            AskEachTime = false, HasPassword = false, HasKey = false, HostKey = null, CertFingerprint = null,
        };
    }

    public static Guid? HostOf(FormData form) => Guid.TryParse(form.Get("host"), out var host) ? host : null;

    /// <summary>The form posted back as the service takes it. Text fields arrive trimmed by the validator; a checkbox is "1" or absent.</summary>
    public static ConnectionInput Read(FormData form, Guid? id, long version)
    {
        string? Opt(string name) => form.Get(name);
        var port = int.TryParse(form.Get("port"), NumberStyles.None, CultureInfo.InvariantCulture, out var p) ? p : (int?)null;
        // a port that is not a number must be told as wrong, not replaced by the default: 0 fails the range check of the input
        if (form.Get("port").Length > 0 && port is null) port = 0;
        // sound and speed belong to a desktop (RDP): a form without script posts the checked "sound" of the RDP group for every kind, so it counts for an RDP only
        // the same for the resolution: a terminal has no picture, so the posted picture group of a form without script is dropped for it
        var rdp = form.Get("kind") == ConnectionKinds.Rdp;
        var ssh = form.Get("kind") == ConnectionKinds.Ssh;
        return new ConnectionInput(id, version, form.Get("name"), form.Get("kind"), Guid.TryParse(form.Get("host"), out var host) ? host : null, Opt("address"), port, Opt("user"), Opt("domain"), Opt("notes"),
            Opt("layout"), ssh ? null : Opt("resolution"), form.Get("driveShare") == "1", form.Get("driveWrite") == "1", rdp ? form.Get("sound") == "1" : null, rdp && form.Get("performance") == "1",
            Opt("program"), Opt("workDir"), form.Get("keepAlive") == "1", Opt("command"),
            form.Get("askEachTime") == "1", Opt("password"), Opt("privateKey"), Opt("passphrase"), form.Get("forgetSecret") == "1",
            Folder: FolderOf(form), Icon: Opt("icon"), Position: PositionOf(form), Colour: Opt("color"), Label: Opt("label"));
    }

    /// <summary>
    /// The form of the page. <paramref name="row"/> is the stored connection (a change: its kind, only its groups) or null (a new one: the kind is the first field and every group is written, the script shows the chosen kind's).
    /// </summary>
    public static Form Build(string action, string kind, ConnectionRow? row, long version, IReadOnlyList<HostRow> machines, Guid? preferredHost, FormState state, IReadOnlyList<string>? folders = null, Connection? prefill = null, bool brief = false)
    {
        var c = row?.Connection ?? prefill;
        var isNew = row is null;
        bool Has(string k) => isNew || kind == k;
        // the groups: where (with the kind, when new), the login, then one group for each kind that is shown, the notes
        var where = new List<IComponent>();
        if (isNew)
            where.Add(new FormSegmented("kind", "rs.f.kind", state, [new(ConnectionKinds.Rdp, "rs.kind_pick.rdp"), new(ConnectionKinds.Vnc, "rs.kind_pick.vnc"), new(ConnectionKinds.Ssh, "rs.kind_pick.ssh")], kind));
        where.Add(new FormControl("name", "rs.f.name", state, maxLength: ConnectionRules.MaxName, start: c?.Name ?? "").Required().Hints("off"));

        // the machine: one of the JulOS list or an address of its own (a list that is not there leaves only the address)
        var host = c?.HostId ?? preferredHost;
        var choose = machines.Count > 0 || host is not null;
        if (choose)
        {
            var choices = new List<Choice> { new("", "rs.f.no_machine") };
            choices.AddRange(machines.OrderBy(m => m.Name, StringComparer.CurrentCultureIgnoreCase).Select(m => new Choice(m.Id.ToString(), "", null, m.Name)));
            if (host is { } known && machines.All(m => m.Id != known)) choices.Add(new Choice(known.ToString(), "rs.f.machine_gone"));
            where.Add(new FormSelect("host", "rs.f.machine", state, [.. choices], host?.ToString() ?? "").Hint("rs.f.machine_hint"));
        }
        // the folder the list groups this connection in: a text with the folders that exist as suggestions (the base's datalist, base decision 733)
        where.Add(new FormControl("folder", "rs.f.folder", state, maxLength: ConnectionRules.MaxFolder, start: c?.Folder ?? "").Hint("rs.f.folder_hint").Hints("off").Suggestions(folders ?? []));
        var addressField = new FormControl("address", "rs.f.address", state, maxLength: 253, start: c?.Address ?? "").Hint(choose ? "rs.f.address_hint" : "rs.f.address_only").Raw().Hints("off");
        where.Add(addressField);
        // a new connection leaves the port empty: the kind's usual one is used (and shown by the script), so changing the kind never leaves the old kind's port behind
        where.Add(new FormControl("port", "rs.f.port", state, ControlKind.Number, start: c is null ? "" : c.Port.ToString(CultureInfo.InvariantCulture)).Range("1", "65535").Hint(isNew ? "rs.f.port_hint" : "rs.f.port_hint_set"));

        // the login: typed here once, kept encrypted, never shown again
        // the user field says what a Mac wants: on a change the field's own hint (VNC only), on a new one a line that shows while VNC is chosen
        var userField = new FormControl("user", "rs.f.user", state, maxLength: ConnectionRules.MaxUser, start: c?.User ?? "").Hints("off");
        if (!isNew && kind == ConnectionKinds.Vnc) userField.Hint(MacHint);
        var login = new List<IComponent> { userField };
        if (isNew) login.Add(KindGroup(ConnectionKinds.Vnc, isNew, new MacUserHint()));
        login.Add(new FormControl("password", "rs.f.password", state, ControlKind.Password, maxLength: ConnectionRules.MaxPassword).NoEcho().Hints("new-password").Hint(c?.HasPassword == true ? "rs.f.secret_kept" : "rs.f.password_hint"));
        login.Add(new FormCheck("askEachTime", "rs.f.ask", state, c?.AskEachTime ?? false));
        if (c is { HasSecret: true }) login.Add(new FormCheck("forgetSecret", "rs.f.forget", state));

        var fields = new List<IComponent>
        {
            new HiddenField("version", version.ToString(CultureInfo.InvariantCulture)),
            new Card("rs.g.connection", [.. where]),
            new Card("rs.g.login", [.. login]),
        };
        if (!isNew) fields.Insert(0, new HiddenField("kind", kind));

        if (Has(ConnectionKinds.Rdp))
        {
            var rdp = new List<IComponent>
            {
                new FormControl("domain", "rs.f.domain", state, maxLength: 64, start: c?.Domain ?? "").Hints("off"),
                new FormSelect("layout", "rs.f.layout", state, [.. ConnectionRules.Layouts.Select(l => new Choice(l, "rs.layout." + l.Replace('-', '_')))], c?.Layout ?? ConnectionRules.DefaultLayout),
                new FormCheck("driveShare", "rs.f.drive", state, c?.DriveShare ?? false),
                new FormCheck("driveWrite", "rs.f.drive_write", state, c?.DriveWrite ?? false),
                new FormCheck("sound", "rs.f.sound", state, c?.Sound ?? true),
                new FormCheck("performance", "rs.f.performance", state, c?.Performance ?? false),
            };
            fields.Add(KindGroup(ConnectionKinds.Rdp, isNew, new Card("rs.g.rdp", [.. rdp])));
        }
        if (Has(ConnectionKinds.Rdp) || Has(ConnectionKinds.Vnc))
        {
            // the picture of a desktop (RDP) and a screen (VNC): one field for both, so a form without script posts it once
            var picture = new Card("rs.g.picture", new FormSelect("resolution", "rs.f.resolution", state, [.. ConnectionRules.Resolutions.Select(r => r.Length == 0 ? new Choice("", "rs.f.resolution_window") : new Choice(r, "", null, r.Replace("x", " \u00d7 ")))], c?.Resolution ?? "").Hint("rs.f.resolution_hint"));
            fields.Add(isNew ? new El(Tag.Div, picture).Set(Attr.Data("kind"), "rdp vnc").Class("kind-group") : picture);
        }
        if (Has(ConnectionKinds.Ssh))
        {
            fields.Add(KindGroup(ConnectionKinds.Ssh, isNew, new Card("rs.g.ssh",
                new FormSelect("program", "rs.f.program", state, Programs, c?.Program ?? "shell"),
                new FormControl("workDir", "rs.f.workdir", state, maxLength: SshLaunchRules.MaxWorkDir, start: c?.WorkDir ?? "").Hint("rs.f.workdir_hint").Raw().Hints("off"),
                new FormCheck("keepAlive", "rs.f.keep", state, c?.KeepAlive ?? false),
                new FormControl("command", "rs.f.command", state, maxLength: SshLaunchRules.MaxCustom, start: c?.Command ?? "").Hint("rs.f.command_hint").Raw().Hints("off"),
                new FormControl("privateKey", "rs.f.key", state, ControlKind.Multiline, maxLength: ConnectionRules.MaxKey).NoEcho().Hint(c?.HasKey == true ? "rs.f.secret_kept" : "rs.f.key_hint"),
                new FormControl("passphrase", "rs.f.passphrase", state, ControlKind.Password, maxLength: ConnectionRules.MaxPassword).NoEcho().Hints("new-password"))));
        }
        // what is rarely used stands under a fold: the mark of the machine (colour, label, the sign in its corner) and the place in the list; open when something of it is set or was just typed
        fields.Add(new FoldCard("rs.g.more",
            new MarkChoice(state, ConnectionRules.Icons, color: c?.Colour ?? "", icon: c?.Icon ?? "").NoneShows(ConnectionMark.SignOf(isNew ? kind : c?.Kind ?? kind, "")),
            new FormControl("label", "rs.f.label", state, maxLength: ServerMark.MaxLabelUnits, start: c?.Label ?? "").Hint("rs.f.label_hint").Raw().Hints("off"),
            new FormControl("position", "rs.f.position", state, ControlKind.Number, start: c?.Position?.ToString(CultureInfo.InvariantCulture) ?? "").Range("1", ConnectionRules.MaxPosition.ToString(CultureInfo.InvariantCulture)).Hint("rs.f.position_hint"))
        { Open = state.Entered || c is { Colour.Length: > 0 } or { Label.Length: > 0 } or { Icon.Length: > 0 } or { Position: not null } });
        fields.Add(new Card("rs.g.notes", new FormControl("notes", "rs.f.notes", state, ControlKind.Multiline, maxLength: ConnectionRules.MaxNotes, start: c?.Notes ?? "")));
        if (brief)
        {
            // the short way in: the name, the address and the kind; everything else, with all its groups, behind "More"
            var first = new List<IComponent> { ((FormControl)where[1]).Autofocus(), addressField, where[0] };       // the plan's order: name (the cursor is in it), address, kind
            var more = where.Where(w => !first.Contains(w)).ToList();
            var all = new List<IComponent> { new HiddenField("version", version.ToString(CultureInfo.InvariantCulture)) };
            all.AddRange(first);
            all.Add(new FoldCard("rs.more", [new Card("rs.g.connection", [.. more]), .. fields.Skip(2)]) { Quiet = true, Open = state.Entered });
            return new Form(action, [.. all]) { Id = "conn-new" };
        }
        fields.Add(new El(Tag.Div, new LinkButton("/connections", "common.cancel", ButtonKind.Quiet) { IconName = Ic.X }, new Button("common.save", ButtonKind.Primary) { IconName = Ic.Check }).Class("form-actions"));
        return new Form(action, [.. fields]) { Id = isNew ? "conn-new" : null };
    }

    /// <summary>A group of the fields of one kind. On the page of a new connection it carries the kind, so the script can show it only while that kind is chosen; without script it is always there (its heading names the kind).</summary>
    private static IComponent KindGroup(string kind, bool isNew, IComponent card) => isNew ? new El(Tag.Div, card).Set(Attr.Data("kind"), kind).Class("kind-group") : card;

    internal const string MacHint = "rs.f.user_mac_hint";

    private sealed class MacUserHint : IComponent
    {
        public void Write(ref Html h)
        {
            h.Open(Tag.P); h.Class("field-hint"u8); h.T(MacHint); h.Close(Tag.P);
        }
    }
}

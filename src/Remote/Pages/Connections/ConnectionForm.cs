using System.Globalization;
using Base.Core;
using Base.Ui;
using Remote.Integrations.JulOs;
using Remote.Integrations.Ssh;

namespace Remote.Connections;

/// <summary>
/// The form of a connection, shared by the page of a new one and the page of an existing one: the fields of <see cref="ConnectionInput"/> and only those the kind has (a domain belongs to RDP, a private key to SSH). The kind is chosen before the
/// form (a link of the new page) and cannot be changed afterwards, so the form never has to change under the person's hands without script (PAGE-01). A secret field is a password field that is never filled back (a stored one is a word
/// beside it); empty keeps what is stored.
/// </summary>
internal static class ConnectionForm
{
    private static readonly Choice[] Programs = [new("shell", "rs.prog.shell"), new("claude", "rs.prog.claude"), new("codex", "rs.prog.codex"), new("custom", "rs.prog.custom")];

    public static string Kind(string? text) => text is not null && ConnectionKinds.All.Contains(text) ? text : "";

    /// <summary>The form posted back as the service takes it. Text fields arrive trimmed by the validator; a checkbox is "1" or absent.</summary>
    public static ConnectionInput Read(FormData form, Guid? id, long version)
    {
        string? Opt(string name) => form.Get(name);
        var port = int.TryParse(form.Get("port"), NumberStyles.None, CultureInfo.InvariantCulture, out var p) ? p : (int?)null;
        // a port that is not a number must be told as wrong, not replaced by the default: 0 fails the range check of the input
        if (form.Get("port").Length > 0 && port is null) port = 0;
        return new ConnectionInput(id, version, form.Get("name"), form.Get("kind"), Guid.TryParse(form.Get("host"), out var host) ? host : null, Opt("address"), port, Opt("user"), Opt("domain"), Opt("notes"),
            Opt("layout"), Opt("resolution"), form.Get("driveShare") == "1", form.Get("driveWrite") == "1", form.Get("sound") == "1", form.Get("performance") == "1",
            Opt("program"), Opt("workDir"), form.Get("keepAlive") == "1", Opt("command"),
            form.Get("askEachTime") == "1", Opt("password"), Opt("privateKey"), Opt("passphrase"), form.Get("forgetSecret") == "1");
    }

    /// <summary>The form of the page. <paramref name="row"/> is the stored connection (a change) or null (a new one, with the starting values of <paramref name="kind"/>).</summary>
    public static Form Build(string action, string kind, ConnectionRow? row, long version, IReadOnlyList<HostRow> machines, Guid? preferredHost, FormState state)
    {
        var c = row?.Connection;
        var rdp = kind == ConnectionKinds.Rdp;
        var ssh = kind == ConnectionKinds.Ssh;
        var fields = new List<IComponent>
        {
            new HiddenField("kind", kind),
            new HiddenField("version", version.ToString(CultureInfo.InvariantCulture)),
            new FormControl("name", "rs.f.name", state, maxLength: ConnectionRules.MaxName, start: c?.Name ?? "").Required().Hints("off"),
        };

        // the machine: one of the JulOS list or an address of its own (a list that is not there leaves only the address)
        var host = c?.HostId ?? preferredHost;
        if (machines.Count > 0 || host is not null)
        {
            var choices = new List<Choice> { new("", "rs.f.no_machine") };
            choices.AddRange(machines.OrderBy(m => m.Name, StringComparer.CurrentCultureIgnoreCase).Select(m => new Choice(m.Id.ToString(), "", null, m.Name)));
            if (host is { } known && machines.All(m => m.Id != known)) choices.Add(new Choice(known.ToString(), "rs.f.machine_gone"));
            fields.Add(new FormSelect("host", "rs.f.machine", state, [.. choices], host?.ToString() ?? "").Hint("rs.f.machine_hint"));
        }
        fields.Add(new FormControl("address", "rs.f.address", state, maxLength: 253, start: c?.Address ?? "").Hint("rs.f.address_hint").Raw().Hints("off"));
        fields.Add(new FormControl("port", "rs.f.port", state, ControlKind.Number, start: (c?.Port ?? ConnectionKinds.DefaultPort(kind)).ToString(CultureInfo.InvariantCulture)).Range("1", "65535"));
        fields.Add(new FormControl("user", "rs.f.user", state, maxLength: ConnectionRules.MaxUser, start: c?.User ?? "").Hints("off"));

        if (rdp) fields.Add(new FormControl("domain", "rs.f.domain", state, maxLength: 64, start: c?.Domain ?? "").Hints("off"));

        // the login: typed here once, kept in the vault of JulOS, never shown again
        fields.Add(new FormControl("password", "rs.f.password", state, ControlKind.Password, maxLength: ConnectionRules.MaxPassword).NoEcho().Hints("new-password").Hint(c?.HasPassword == true ? "rs.f.secret_kept" : "rs.f.password_hint"));
        if (ssh)
        {
            fields.Add(new FormControl("privateKey", "rs.f.key", state, ControlKind.Multiline, maxLength: ConnectionRules.MaxKey).NoEcho().Hint(c?.HasKey == true ? "rs.f.secret_kept" : "rs.f.key_hint"));
            fields.Add(new FormControl("passphrase", "rs.f.passphrase", state, ControlKind.Password, maxLength: ConnectionRules.MaxPassword).NoEcho().Hints("new-password"));
        }
        fields.Add(new FormCheck("askEachTime", "rs.f.ask", state, c?.AskEachTime ?? false));
        if (c is { HasSecret: true }) fields.Add(new FormCheck("forgetSecret", "rs.f.forget", state));

        if (rdp)
        {
            fields.Add(new FormSelect("layout", "rs.f.layout", state, [.. ConnectionRules.Layouts.Select(l => new Choice(l, "rs.layout." + l.Replace('-', '_')))], c?.Layout ?? ConnectionRules.DefaultLayout));
            fields.Add(new FormCheck("sound", "rs.f.sound", state, c?.Sound ?? true));
            fields.Add(new FormCheck("performance", "rs.f.performance", state, c?.Performance ?? false));
            fields.Add(new FormCheck("driveShare", "rs.f.drive", state, c?.DriveShare ?? false));
            fields.Add(new FormCheck("driveWrite", "rs.f.drive_write", state, c?.DriveWrite ?? false));
        }
        if (!ssh) fields.Add(new FormSelect("resolution", "rs.f.resolution", state, [.. ConnectionRules.Resolutions.Select(r => r.Length == 0 ? new Choice("", "rs.f.res_window") : new Choice(r, "", null, r))], c?.Resolution ?? ""));
        if (ssh)
        {
            fields.Add(new FormSelect("program", "rs.f.program", state, Programs, c?.Program ?? "shell"));
            fields.Add(new FormControl("workDir", "rs.f.workdir", state, maxLength: SshLaunchRules.MaxWorkDir, start: c?.WorkDir ?? "").Hint("rs.f.workdir_hint").Raw().Hints("off"));
            fields.Add(new FormCheck("keepAlive", "rs.f.keep", state, c?.KeepAlive ?? false));
            fields.Add(new FormControl("command", "rs.f.command", state, maxLength: SshLaunchRules.MaxCustom, start: c?.Command ?? "").Hint("rs.f.command_hint").Raw().Hints("off"));
        }
        fields.Add(new FormControl("notes", "rs.f.notes", state, ControlKind.Multiline, maxLength: ConnectionRules.MaxNotes, start: c?.Notes ?? ""));
        fields.Add(new El(Tag.Div, new LinkButton("/connections", "common.cancel", ButtonKind.Quiet) { IconName = Ic.X }, new Button("common.save", ButtonKind.Primary) { IconName = Ic.Check }).Class("form-actions"));
        return new Form(action, [.. fields]);
    }
}

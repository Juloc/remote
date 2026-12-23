using Base.Core;
using Remote.Integrations.Ssh;

namespace Remote.Connections;

/// <summary>
/// What the form of a connection posts, for a new one and for a change. <see cref="Id"/> null makes a new connection; a change names the connection and the <see cref="Version"/> the person read, so a change that was made elsewhere meanwhile is
/// refused (<c>connections.conflict</c>) and not overwritten. A secret field that is empty keeps what is stored; <see cref="ForgetSecret"/> drops it. The input checks itself (<see cref="Clean"/>, FORM-02): every wrong field at once.
/// </summary>
public sealed record ConnectionInput(
    Guid? Id, long Version, string Name, string Kind, Guid? HostId = null, string? Address = null, int? Port = null, string? User = null, string? Domain = null, string? Notes = null,
    string? Layout = null, string? Resolution = null, bool DriveShare = false, bool DriveWrite = false, bool? Sound = null, bool Performance = false,
    string? Program = null, string? WorkDir = null, bool KeepAlive = false, string? Command = null,
    bool AskEachTime = false, string? Password = null, string? PrivateKey = null, string? Passphrase = null, bool ForgetSecret = false,
    string? Folder = null, string? Icon = null, int? Position = null, string? Colour = null, string? Label = null)
{
    /// <summary>Checks and cleans the fields: what does not belong to the kind (a domain on a terminal) is dropped, the port gets its default. The secret it returns holds only what was typed now (empty: keep what is stored).</summary>
    public (Connection Value, ConnectionSecret Typed, Validator Check) Clean()
    {
        var v = new Validator();
        var kind = v.OneOf("kind", Kind, ConnectionKinds.All);
        var name = v.Text("name", Name, ConnectionRules.MaxName);
        var rdp = kind == ConnectionKinds.Rdp;
        var ssh = kind == ConnectionKinds.Ssh;

        if (Id is null && Version != 0) v.Fail("version", Validator.NotValid);
        if (Id is not null && Version <= 0) v.Fail("version", Validator.NotValid);

        var address = (Address ?? "").Trim();
        if (address.Length > 0 && !ConnectionRules.Address().IsMatch(address)) v.Fail("address", Validator.NotValid);
        if (address.Length == 0 && HostId is null) v.Fail("address", Validator.Required);
        var port = Port is null ? ConnectionKinds.DefaultPort(kind) : v.Int("port", Port, 1, 65535);
        var user = v.OptionalText("user", User, ConnectionRules.MaxUser);
        // "DOMAIN\" has no user after the backslash: nothing to sign in with, so the form says so instead of the session failing later
        if (rdp && user.Trim().EndsWith('\\')) v.Fail("user", Validator.NotValid);
        var folder = v.OptionalText("folder", Folder, ConnectionRules.MaxFolder);
        var icon = (Icon ?? "").Trim();
        if (icon.Length > 0 && !ConnectionRules.Icons.Contains(icon, StringComparer.Ordinal)) v.Fail("icon", Validator.NotValid);
        var colour = (Colour ?? "").Trim();
        if (colour.Length > 0 && ConnectionRules.ColourOf(colour).Length == 0) v.Fail("color", Validator.NotValid);
        var label = (Label ?? "").Trim();
        if (label.Length > 0 && ConnectionRules.LabelOf(label).Length == 0) v.Fail("label", Validator.NotValid);
        int? position = Position is null ? null : v.Int("position", Position, 1, ConnectionRules.MaxPosition);
        var notes = v.OptionalText("notes", Notes, ConnectionRules.MaxNotes, multiline: true).Replace("\r\n", "\n").Replace('\r', '\n');

        // RDP only: domain, keyboard layout, drive; the picture (RDP, VNC): fixed resolution; sound and speed: RDP
        var domain = "";
        var layout = ConnectionRules.DefaultLayout;
        if (rdp)
        {
            domain = (Domain ?? "").Trim();
            if (!ConnectionRules.Domain().IsMatch(domain)) v.Fail("domain", Validator.NotValid);
            layout = string.IsNullOrEmpty(Layout) ? ConnectionRules.DefaultLayout : Layout;
            if (!ConnectionRules.Layouts.Contains(layout)) v.Fail("layout", Validator.NotValid);
        }
        var resolution = "";
        if (!ssh)
        {
            resolution = Resolution ?? "";
            if (!ConnectionRules.Resolutions.Contains(resolution)) v.Fail("resolution", Validator.NotValid);
        }
        else if (!string.IsNullOrEmpty(Resolution)) v.Fail("resolution", Validator.NotValid);
        // sound (default on) and speed over looks are for a desktop (RDP) only; the form and the session menu write the same stored values
        if (!rdp)
        {
            if (Sound is not null) v.Fail("sound", Validator.NotValid);
            if (Performance) v.Fail("performance", Validator.NotValid);
        }
        var share = rdp && DriveShare;
        var write = share && DriveWrite;

        // A field of another kind is told as wrong, not dropped: the one form shows every field when it has no script (PAGE-01), so a value typed into a field of the other kind says what it was meant for
        if (!rdp)
        {
            if (!string.IsNullOrWhiteSpace(Domain)) v.Fail("domain", Validator.NotValid);
            if (DriveShare) v.Fail("driveShare", Validator.NotValid);
            else if (DriveWrite) v.Fail("driveWrite", Validator.NotValid);
            if (!string.IsNullOrEmpty(Layout) && Layout != ConnectionRules.DefaultLayout) v.Fail("layout", Validator.NotValid);
        }
        if (!ssh)
        {
            if (!string.IsNullOrWhiteSpace(WorkDir)) v.Fail("workDir", Validator.NotValid);
            if (!string.IsNullOrWhiteSpace(Command)) v.Fail("command", Validator.NotValid);
            if (KeepAlive) v.Fail("keepAlive", Validator.NotValid);
            if (!string.IsNullOrEmpty(Program) && Program != "shell") v.Fail("program", Validator.NotValid);
            if (!string.IsNullOrEmpty(Passphrase)) v.Fail("passphrase", Validator.NotValid);
        }

        // SSH only: what starts (shell, Claude Code, Codex or an own command), where, and whether it lives on in tmux
        SshLaunch launch = SshLaunch.Shell;
        if (ssh)
        {
            var (checkedLaunch, _) = SshLaunchRules.Validate(Program ?? "shell", WorkDir ?? "", KeepAlive, Command ?? "");
            if (checkedLaunch is null) v.Fail(FieldOfLaunchProblem(), Validator.NotValid);
            else launch = checkedLaunch;
        }

        // secrets: typed now (an empty field keeps what is stored). A private key is for a terminal only. Asking each time stores none, so typing one at the same time says two things
        var password = Password ?? "";
        var key = ssh ? (PrivateKey ?? "").Replace("\r\n", "\n").Trim() : "";
        var passphrase = ssh ? Passphrase ?? "" : "";
        if (password.Length > ConnectionRules.MaxPassword) v.Fail("password", Validator.TooLong);
        if (passphrase.Length > ConnectionRules.MaxPassword) v.Fail("passphrase", Validator.TooLong);
        if (!ssh && !string.IsNullOrEmpty(PrivateKey)) v.Fail("privateKey", Validator.NotValid);
        if (key.Length > ConnectionRules.MaxKey) v.Fail("privateKey", Validator.TooLong);
        else if (key.Length > 0 && !key.StartsWith("-----BEGIN ", StringComparison.Ordinal)) v.Fail("privateKey", Validator.NotValid);
        if (AskEachTime && (password.Length > 0 || key.Length > 0 || passphrase.Length > 0)) v.Fail("askEachTime", Validator.NotValid);

        var value = new Connection(Id ?? Guid.Empty, name, kind, HostId, address, port, user, domain, notes, layout, resolution, share, write, rdp && (Sound ?? true), rdp && Performance,
            launch.Program, launch.WorkDir, launch.KeepAlive, launch.Custom, AskEachTime, HasPassword: false, HasKey: false, HostKey: null, CertFingerprint: null, Folder: folder, Icon: icon, Position: position, Colour: colour, Label: label);
        return (value, new ConnectionSecret(password, key, passphrase), v);
    }

    /// <summary>Which field the problem of <see cref="SshLaunchRules.Validate"/> is about,</summary>
    private string FieldOfLaunchProblem()
    {
        var program = (Program ?? "shell").Trim().ToLowerInvariant();
        if (!SshLaunchRules.Programs.Contains(program)) return "program";
        var command = (Command ?? "").Trim();
        if (command.Length > SshLaunchRules.MaxCustom || command.Any(char.IsControl) || (program == "custom" && command.Length == 0)) return "command";
        return "workDir";
    }
}

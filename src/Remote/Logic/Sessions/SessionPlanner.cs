using Base.Core;
using Base.Service;
using Remote.Connections;
using Remote.Integrations;
using Remote.Integrations.Display;
using Remote.Integrations.Display.Rdp;
using Remote.Integrations.Display.Vnc;
using Remote.Integrations.Ssh;

namespace Remote.Sessions;

/// <summary>
/// Turns a stored connection, what the person typed now and the settings into a ticket: the target (host, login, trust, what starts) goes into the one-time ticket in the server's memory, the browser gets the ticket's name and what it
/// draws with (<see cref="TicketReply"/>). The rules are those of the old JulOS endpoint, moved: a typed password wins over the stored one, a connection that asks each time has none stored, a stored login is the only source of
/// what a terminal starts (never the request), and the secret never leaves the server.
/// </summary>
public sealed class SessionPlanner(ScreenTickets screens, SshTickets terminals, TrustWriter trust)
{
    public const string PasswordNeeded = "session.password_needed", NoPicture = "session.no_picture", TooManyOpen = "session.too_many";

    public Result<TicketReply> Plan(Caller caller, ClientInfo client, StoredConnection stored, string host, TicketBody body, SessionLimits limits)
    {
        var c = stored.Connection;
        var userId = caller.UserId;
        var password = string.IsNullOrEmpty(body.Password) ? stored.Secret.Password : body.Password;
        var hasKey = c.Kind == ConnectionKinds.Ssh && !string.IsNullOrEmpty(stored.Secret.PrivateKey);
        if (string.IsNullOrEmpty(password) && c.Kind != ConnectionKinds.Vnc && !hasKey) return Error.Invalid(PasswordNeeded, "A password is needed.");
        password ??= "";
        var user = string.IsNullOrWhiteSpace(body.Username) ? c.User : body.Username.Trim();
        var slot = SessionRegistry.SlotOf(userId, c.Id, body.Sid);

        if (c.Kind == ConnectionKinds.Ssh)
        {
            var options = new SshConnectOptions(host, c.Port, user, password, SshProtocol.Clamp(body.Cols ?? 80, SshProtocol.MinCols, SshProtocol.MaxCols), SshProtocol.Clamp(body.Rows ?? 24, SshProtocol.MinRows, SshProtocol.MaxRows))
            {
                PrivateKey = stored.Secret.PrivateKey,
                Passphrase = stored.Secret.Passphrase,
                Network = limits.Network,
            };
            // what starts comes only from the stored connection, never from the request
            var launch = new SshLaunch(c.Program, c.WorkDir, c.KeepAlive, c.Command);
            var target = new SshTarget(userId, options, c.HostKey, body.AcceptHostKey, trust.ForHostKey(caller, c.Id), slot, launch, c.Name, c.Id, Math.Clamp(body.Tab ?? 0, 0, 9),
                new KeptInfo(c.Id, c.Name, DeviceLabel.From(client.UserAgent), User: caller.Name));
            var ticket = terminals.Create(userId, target, session: caller.SessionId);
            return ticket is null ? Error.Conflict(TooManyOpen, "Too many open connections.") : new TicketReply(ticket, c.Kind, options.Cols, options.Rows, "ssh");
        }

        if (!ScreenStream.IsAvailable) return new Error(ErrorKind.Unavailable, NoPicture, "The picture is not available on this server.");
        // forgetting is for VNC only: an RDP computer is always reached through TLS
        var certificate = new CertificateTrust(c.CertFingerprint, body.AcceptCert, trust.ForCertificate(caller, c.Id),
            c.Kind == ConnectionKinds.Vnc ? body.ForgetCert : null, trust.ForForgetting(caller, c.Id));
        var layout = KeyboardLayouts.ClientKey(c.Layout);
        var fixedSize = ParseResolution(c.Resolution);
        var width = fixedSize?.W ?? Math.Clamp(body.Width ?? 900, 400, 4096);
        var height = fixedSize?.H ?? Math.Clamp(body.Height ?? 1600, 300, 4096);
        var info = new KeptInfo(c.Id, c.Name, DeviceLabel.From(client.UserAgent), layout, User: caller.Name);

        if (c.Kind == ConnectionKinds.Vnc)
        {
            var vnc = new VncOptions { Host = host, Port = c.Port, Password = password, UserName = user, CertificateCheck = certificate.Check, Network = limits.Network };
            var vw = width & ~1;
            var vh = height & ~1;
            var vticket = screens.Create(userId, ScreenTarget.ForVnc(vnc, slot, trust: certificate) with { Info = info }, session: caller.SessionId);
            return vticket is null ? Error.Conflict(TooManyOpen, "Too many open connections.") : new TicketReply(vticket, c.Kind, vw, vh, "stream", null, layout);
        }

        var w = width & ~3;
        var h = height & ~1;
        var rdp = new RdpOptions
        {
            Host = host, Port = c.Port, UserName = user, Password = password, Width = w & ~1, Height = h,
            Domain = body.Domain is null ? c.Domain : body.Domain.Trim(), KeyboardLayout = KeyboardLayouts.WindowsId(c.Layout), CertificateCheck = certificate.Check, CertificateWasKnown = () => certificate.WasKnown, Network = limits.Network, Sound = c.Sound, PreferSpeed = c.Performance,
            // fewer colours can only be asked for while connecting; a kept session keeps what it was opened with
            ColorDepth = body.Quality == StreamQualityPolicy.FastestId ? 16 : 32,
        };
        // a drive only when the connection asks for it and the installation has a folder for it (the setting names the root; the session gets only the person's own subfolder of it, decision 25)
        var drive = c.DriveShare ? limits.Drive.For(userId.ToString("D"), c.DriveWrite) : null;
        var mode = drive is null ? null : drive.Writable ? "rw" : "ro";
        var ticket2 = screens.Create(userId, new ScreenTarget(rdp, slot, Trust: certificate, Drive: drive, Info: info with { Drive = mode }), session: caller.SessionId);
        return ticket2 is null ? Error.Conflict(TooManyOpen, "Too many open connections.") : new TicketReply(ticket2, c.Kind, w & ~1, h & ~1, "stream", mode, layout);
    }

    /// <summary>"1920x1080" as a size; empty (the window decides) or anything else is null.</summary>
    internal static (int W, int H)? ParseResolution(string? text)
    {
        var parts = (text ?? "").Split('x');
        return parts.Length == 2 && int.TryParse(parts[0], out var w) && int.TryParse(parts[1], out var h) && w is >= 400 and <= 4096 && h is >= 300 and <= 4096 ? (w, h) : null;
    }
}

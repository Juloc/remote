namespace Remote.Integrations.Display.Rdp;

public sealed class RdpOptions
{
    public required string Host { get; init; }

    public int Port { get; init; } = 3389;

    // "user", "DOMAIN\user" or "user@domain"; a separate Domain wins over one written into the name.
    public string UserName { get; init; } = "";

    public string Domain { get; init; } = "";

    public string Password { get; init; } = "";

    // The size asked for. The server decides; RdpClient.Width and Height say what it became.
    public int Width { get; init; } = 1280;

    public int Height { get; init; } = 800;

    // Bits a pixel asked for, settled when the connection is made: 32 is full colour, 16 asks the server for fewer colours (less to draw and
    // to send; the graphics pipeline is not offered then). Anything but 16 counts as 32. The server decides; RdpClient.ColorDepth says what it became.
    public int ColorDepth { get; init; } = 32;

    // Two or more: the desktop spans these monitors and is the rectangle around them (Width and Height do not count); they have to pass
    // MonitorLayout.Check, or the connect fails. None or one: one screen of Width by Height.
    public IReadOnlyList<RdpMonitor> Monitors { get; init; } = [];

    // Windows' keyboard layout id, e.g. 0x407 for German.
    public uint KeyboardLayout { get; init; } = 0x409;

    // RDP servers nearly always present a certificate they made themselves. When false, the certificate has to
    // be one this machine trusts and has to carry the host's name.
    public bool IgnoreCertificate { get; init; } = true;

    // Trust on first use: called in the TLS handshake with the certificate's fingerprint ("SHA256:AB:CD:..."), before any credentials are sent.
    // Returning false ends the handshake (the exception carries the fingerprint, see RdpException.CertificateFingerprint). When set, this
    // replaces IgnoreCertificate: whether the certificate is signed by anybody does not matter, only whether it is the one that was seen before.
    public Func<string, bool>? CertificateCheck { get; init; }

    // Asked after the handshake: is the certificate the server showed one this machine already knew (a stored or confirmed fingerprint)?
    // Only used when the client offered the sign-in before the session (it had credentials) and the server chose plain TLS: then the
    // password goes in the Client Info only for a known certificate; for an unknown one the connect stops with RdpException.CertificateToTrust
    // (decision 29: the person trusts the fingerprint once, then it is known). Unset means "not known": a first use is no proof that the server
    // is the one the person meant, and whoever answered could have talked the client out of the safer sign-in.
    public Func<bool>? CertificateWasKnown { get; init; }

    // What the connection may reach (SEC-09, decision 24): by default the LAN but never the server itself or its own networks. The session planner sets the rules of the settings; a test that connects to its own machine sets them on purpose.
    public Base.Web.Net.OutboundRules Network { get; init; } = Remote.Integrations.RemoteOutbound.Strict;

    public string ClientName { get; init; } = "Remote";

    // Not used any more: the base's guard connects with its own fixed 5 s (decision 24). Kept only so the tests that set it compile; remove with them.
    public TimeSpan ConnectTimeout { get; init; } = TimeSpan.FromSeconds(10);

    // One limit for the whole of ConnectAsync: the TCP connect, the X.224 answer, TLS, the sign-in before the session, the MCS connect and
    // the server's own finishing messages. A host that accepts and then stays silent ends here with "did not answer in time".
    public TimeSpan SignInTimeout { get; init; } = TimeSpan.FromSeconds(60);

    // Whether the remote desktop should send its sound at all (the sound channel has to be added as well).
    public bool Sound { get; init; }

    // "Leistung vor Aussehen": the server is asked to spare the looks (no wallpaper, no animations, no themes, no font smoothing),
    // so it draws less and the stream has less to encode. Windows honours this; xrdp only with perf.allow_client_experiencesettings=true in xrdp.ini.
    public bool PreferSpeed { get; init; }
}

// What the session tells whoever shows it: the callbacks of IScreenHandler (the same ones the VNC client uses).
public interface IRdpHandler : IScreenHandler
{
}

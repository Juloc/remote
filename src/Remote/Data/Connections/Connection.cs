using Remote.Integrations.JulOs;

namespace Remote.Connections;

/// <summary>The kinds of a saved connection: a Windows desktop (RDP), a screen (VNC), a terminal (SSH).</summary>
public static class ConnectionKinds
{
    public const string Rdp = "rdp", Vnc = "vnc", Ssh = "ssh";

    public static readonly string[] All = [Rdp, Vnc, Ssh];

    /// <summary>The icon of a kind, shown when the connection chose none of its own.</summary>
    public static string IconOf(string kind) => kind switch { Ssh => "terminal", Vnc => "laptop", _ => "monitor" };

    public static int DefaultPort(string kind) => kind switch { Ssh => 22, Vnc => 5900, _ => 3389 };
}

/// <summary>
/// What a connection is, without its secrets: where it goes (a machine of the JulOS list by <see cref="HostId"/>, or an address of its own), how it logs in (the user; <see cref="HasPassword"/> and <see cref="HasKey"/> only say that a secret is stored),
/// and what the engine takes of it (RDP: domain, keyboard layout, resolution, drive, sound, speed; SSH: what starts, where, in tmux or not). <see cref="HostKey"/> and <see cref="CertFingerprint"/> are what was trusted at the first use (SSH, RDP and VNC).
/// This is what a list and a page may hold; the secrets are in <see cref="StoredConnection"/>, which no page gets.
/// <see cref="VaultItem"/> is the id of the item of the person's Vaultwarden that the person chose for this connection (decision 11): only the id, never a secret, and the server never reads the item.
/// <see cref="Folder"/> is the optional folder the list groups the connection in (empty: none); it is only a label, not a place. <see cref="Icon"/> is the optional own icon, a name of <see cref="ConnectionRules.Icons"/> (empty: the icon of the kind, <see cref="ConnectionKinds.IconOf"/>). <see cref="Position"/> is the optional place in the list (1 and up; none: after those that have one), set by hand or by "Move up" and "Move down".
/// </summary>
public sealed record Connection(
    Guid Id, string Name, string Kind, Guid? HostId, string Address, int Port, string User, string Domain, string Notes,
    string Layout, string Resolution, bool DriveShare, bool DriveWrite, bool Sound, bool Performance,
    string Program, string WorkDir, bool KeepAlive, string Command,
    bool AskEachTime, bool HasPassword, bool HasKey, string? HostKey, string? CertFingerprint, string? VaultItem = null,
    string Folder = "", string Icon = "", int? Position = null, string Colour = "", string Label = "")
{
    /// <summary>The letters of its mark in the person's list (docs/DECISIONS.md 53): made with the others, so no two are the same; never kept, empty where the list is not known (<see cref="Label"/> is what the person chose).</summary>
    public string Mark { get; init; } = "";

    /// <summary>Whether a secret is stored (a person who typed one is never asked for it again).</summary>
    public bool HasSecret => HasPassword || HasKey;

    /// <summary>What the target is, so a changed target drops the secret and the trust that belonged to the old one: the kind, the machine or address, the port and the user.</summary>
    public bool SameTarget(Connection other) => Kind == other.Kind && HostId == other.HostId && string.Equals(Address, other.Address, StringComparison.OrdinalIgnoreCase) && Port == other.Port && User == other.User;

    /// <summary>What the trust belongs to (the secret of a user does not change it).</summary>
    public bool SamePlace(Connection other) => Kind == other.Kind && HostId == other.HostId && string.Equals(Address, other.Address, StringComparison.OrdinalIgnoreCase) && Port == other.Port;
}

/// <summary>The secrets of a connection (a password, a private key and its passphrase), as they are stored in the vault. Never printed: <see cref="ToString"/> says only what is there.</summary>
public sealed record ConnectionSecret(string Password = "", string PrivateKey = "", string Passphrase = "")
{
    public static readonly ConnectionSecret None = new();

    public bool IsEmpty => Password.Length == 0 && PrivateKey.Length == 0 && Passphrase.Length == 0;

    public override string ToString() => $"ConnectionSecret(password: {Password.Length > 0}, key: {PrivateKey.Length > 0}, passphrase: {Passphrase.Length > 0})";
}

/// <summary>A connection with its secrets: what the session needs on the server (never sent to a page or to the browser).</summary>
public sealed record StoredConnection(Connection Connection, ConnectionSecret Secret);

/// <summary>A connection as the list and the pages show it: its version in the vault (for a save that must not overwrite another change), when it changed, and the machine it belongs to.</summary>
/// <param name="Quick">True for a quick connection (typed to connect once, kept in the server's memory only, never in the vault): it has no page of its own to change or delete, and its version is not a version of the vault.</param>
/// <param name="MachineName">The name of the machine in the JulOS list; null when the connection has an address of its own, or the list was not there.</param>
/// <param name="AgentOnline">Whether the agent of the machine is connected now; null when there is no machine, no agent, or no list.</param>
public sealed record ConnectionRow(Connection Connection, long Version, DateTimeOffset Updated, string? MachineName, bool? AgentOnline, string? MachineHost = null, bool Quick = false);

/// <summary>What the list of the connections shows: the connections, the machines of JulOS that have none yet, and what could not be read.</summary>
/// <param name="Machines">The machines without a connection (empty when the list of machines was not available).</param>
/// <param name="Unreadable">Entries that are not connections of this version of the app (written by a newer one, or damaged): they are kept as they are and not shown.</param>
/// <param name="HostsKnown">False when the list of machines could not be had (the right <c>hosts</c> is not granted, or JulOS did not answer); the connections are shown all the same.</param>
/// <param name="LastKnown">True when JulOS does not answer now and the connections are those it gave last.</param>
/// <param name="JulOsProblem">The code of what keeps JulOS from adding its connections (<c>julos.…</c>), while the person's own ones are shown; null when nothing is missing.</param>
public sealed record ConnectionList(IReadOnlyList<ConnectionRow> Connections, IReadOnlyList<HostRow> Machines, int Unreadable, bool HostsKnown, string? JulOsProblem = null, bool LastKnown = false);

/// <summary>The answer of a save: the id and the new version in the vault.</summary>
public sealed record SavedConnection(Guid Id, long Version);

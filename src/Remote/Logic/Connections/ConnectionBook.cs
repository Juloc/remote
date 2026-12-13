using Base.Core;
using Base.Service;
using Remote.Integrations.JulOs;

namespace Remote.Connections;

/// <summary>
/// The connections of a person: one entry of the JulOS vault each, key <c>conn.&lt;id&gt;</c> (<see cref="ConnectionJson"/>), nothing in this app's own database. Reads, merges the list of machines, and writes with the version that was read,
/// so two devices that change the same connection never overwrite each other (a conflict is an error with a text). No transaction: the vault is the one store, and one entry is one call. Secrets stay inside the entry and the
/// <see cref="StoredConnection"/>; every result for a page is a <see cref="Connection"/> that only says whether a secret is stored.
/// </summary>
public sealed class ConnectionBook(IJulOsDoors doors, QuickConnections? quick = null)
{
    /// <summary>How many entries are read at the same time when the list is made (the vault gives the keys; every value is one call).</summary>
    public const int ReadParallel = 6;

    /// <summary>How often a change of the trust (a host key, a certificate) tries again after another change came in between.</summary>
    public const int TrustTries = 3;

    /// <summary>The "version" of a quick connection (it has none in the vault): a write of it goes to the server's memory, never to the vault.</summary>
    public const long QuickVersion = -1;

    // ---- reads ----

    /// <summary>The list: every connection with the machine it belongs to, and the machines of JulOS that have none. A list of machines that is not there does not stop the list (<see cref="ConnectionList.HostsKnown"/>).</summary>
    public async ValueTask<Result<ConnectionList>> ListAsync(JulOsAccess access, CancellationToken ct)
    {
        var entries = await doors.ListEntriesAsync(access, ct);
        if (!entries.Ok) return DoorErrors.Of(entries);
        var mine = entries.Value!.Where(e => ConnectionJson.IdOf(e.Key) is not null).ToList();

        var hostsTask = access.Has(JulOsLink.Hosts) ? doors.ListHostsAsync(access, ct) : Task.FromResult(DoorResult<IReadOnlyList<HostRow>>.Fail(DoorFailure.Denied));
        var read = new Loaded[mine.Count];
        await Parallel.ForEachAsync(Enumerable.Range(0, mine.Count), new ParallelOptions { MaxDegreeOfParallelism = ReadParallel, CancellationToken = ct }, async (i, token) =>
        {
            var got = await doors.GetEntryAsync(access, mine[i].Key, token);
            if (got.Failure == DoorFailure.NotFound) read[i] = new(null, mine[i], null, Gone: true);        // deleted while the list was made: not an error
            else if (!got.Ok) read[i] = new(null, mine[i], DoorErrors.Of(got));
            else read[i] = new(ConnectionJson.Read(ConnectionJson.IdOf(mine[i].Key)!.Value, got.Value!.Value)?.Connection, mine[i], null);
        });
        if (read.FirstOrDefault(r => r.Error is not null)?.Error is { } failed) return failed;
        var hosts = await hostsTask;

        var byHost = hosts.Ok ? hosts.Value!.ToDictionary(h => h.Id) : [];
        var rows = read.Where(r => r.Value is not null)
            .Select(r => Row(r.Value!, r.Entry.Version, r.Entry.Updated, byHost))
            .ToList();
        rows = [.. ConnectionOrder.Sort(rows)];
        var withConnection = rows.Select(r => r.Connection.HostId).OfType<Guid>().ToHashSet();
        var machines = hosts.Ok ? hosts.Value!.Where(h => !withConnection.Contains(h.Id)).ToList() : [];
        return new ConnectionList(rows, machines, read.Count(r => r.Value is null && !r.Gone), hosts.Ok);
    }

    private sealed record Loaded(Connection? Value, VaultEntryInfo Entry, Error? Error, bool Gone = false);

    private static ConnectionRow Row(Connection c, long version, DateTimeOffset updated, IReadOnlyDictionary<Guid, HostRow> hosts) =>
        c.HostId is { } id && hosts.TryGetValue(id, out var host) ? new(c, version, updated, host.Name, host.Agent?.Online) : new(c, version, updated, null, null);

    /// <summary>One connection with its version and its machine (when the list of machines is there).</summary>
    public async ValueTask<Result<ConnectionRow>> ReadAsync(JulOsAccess access, Guid id, CancellationToken ct)
    {
        var got = await GetAsync(access, id, ct);
        if (!got.Ok) return got.Error!;
        var (stored, version, updated) = got.Value;
        HostRow? host = null;
        if (stored.Connection.HostId is { } hostId && access.Has(JulOsLink.Hosts))
        {
            var hosts = await doors.ListHostsAsync(access, ct);
            if (hosts.Ok) host = hosts.Value!.FirstOrDefault(h => h.Id == hostId);
        }
        return new ConnectionRow(stored.Connection, version, updated, host?.Name, host?.Agent?.Online, host?.Hostname is { Length: > 0 } name && ConnectionRules.Address().IsMatch(name) ? name : null, Quick: version == QuickVersion);
    }

    /// <summary>The machine (host id) of one of the person's own connections, read from the connection only: no list of machines is asked (the agent door polls every 2 s).</summary>
    public async ValueTask<Result<Guid?>> HostIdAsync(JulOsAccess access, Guid id, CancellationToken ct)
    {
        var got = await GetAsync(access, id, ct);
        return got.Ok ? got.Value.Stored.Connection.HostId : got.Error!;
    }

    /// <summary>One connection with its secrets, for the server's own use (a session). Never for a page.</summary>
    public async ValueTask<Result<StoredConnection>> OpenAsync(JulOsAccess access, Guid id, CancellationToken ct)
    {
        var got = await GetAsync(access, id, ct);
        return got.Ok ? got.Value.Stored : got.Error!;
    }

    /// <summary>Where a connection goes: its own address, else the host name of its machine in the JulOS list. A machine without a host name (or a list that is not there) is an error with a text, never a guess.</summary>
    public async ValueTask<Result<string>> AddressOfAsync(JulOsAccess access, Connection connection, CancellationToken ct)
    {
        if (connection.Address.Length > 0) return connection.Address;
        if (connection.HostId is not { } hostId || !access.Has(JulOsLink.Hosts)) return Error.Conflict("session.no_address", "This connection has no address.");
        var hosts = await doors.ListHostsAsync(access, ct);
        if (!hosts.Ok) return DoorErrors.Of(hosts);
        return hosts.Value!.FirstOrDefault(h => h.Id == hostId)?.Hostname is { Length: > 0 } name && ConnectionRules.Address().IsMatch(name) ? name : Error.Conflict("session.no_address", "This machine has no host name.");
    }

    /// <summary>Keeps a quick connection (a target and a login typed to connect once) in the server's memory for the person, under a new id; nothing goes to the vault.</summary>
    public Result<Guid> AddQuick(JulOsAccess access, StoredConnection stored)
    {
        if (quick is null) return Error.Conflict("connections.quick_off", "Quick connect is not available.");
        var id = Ids.New();
        return quick.Add(access.Sub, stored with { Connection = stored.Connection with { Id = id, HasPassword = stored.Secret.Password.Length > 0, HasKey = stored.Secret.PrivateKey.Length > 0 } }) ? id : Error.Conflict("connections.quick_full", "There are too many quick connections open.");
    }

    /// <summary>One connection of the person: a quick one from the server's memory (version <see cref="QuickVersion"/>) or else the vault entry. <paramref name="vaultOnly"/>: the vault entry only (a change or a delete never touches a quick connection).</summary>
    private async ValueTask<Result<(StoredConnection Stored, long Version, DateTimeOffset Updated)>> GetAsync(JulOsAccess access, Guid id, CancellationToken ct, bool vaultOnly = false)
    {
        if (!vaultOnly && quick?.Get(access.Sub, id) is { } q) return (q.Stored, QuickVersion, q.Made);
        var got = await doors.GetEntryAsync(access, ConnectionJson.KeyOf(id), ct);
        if (!got.Ok) return DoorErrors.Of(got);
        var stored = ConnectionJson.Read(id, got.Value!.Value);
        return stored is null ? DoorErrors.Unreadable() : (stored, got.Value.Version, got.Value.Updated);
    }

    // ---- writes ----

    /// <summary>
    /// Makes or changes a connection. A new one needs room (<see cref="ConnectionRules.MaxPerPerson"/>). A change must be of the version that was read. A secret that was not typed stays; a changed target (kind, machine or address, port, user)
    /// drops the stored secret unless a new one is typed, and a changed place (not the user) drops the trust that belonged to the old one: a password never goes to another target than the one it was saved for.
    /// </summary>
    public async ValueTask<Result<SavedConnection>> SaveAsync(JulOsAccess access, ConnectionInput input, CancellationToken ct)
    {
        var (value, typed, check) = input.Clean();
        if (!check.Ok) return check.Error!;
        if (input.Id is not { } id)
        {
            var entries = await doors.ListEntriesAsync(access, ct);
            if (!entries.Ok) return DoorErrors.Of(entries);
            if (entries.Value!.Count(e => ConnectionJson.IdOf(e.Key) is not null) >= ConnectionRules.MaxPerPerson) return Error.Conflict("connections.full", "There are too many connections.");
            var made = Ids.New();
            var put = await doors.PutEntryAsync(access, ConnectionJson.KeyOf(made), ConnectionJson.Write(new StoredConnection(value with { Id = made }, input.AskEachTime ? ConnectionSecret.None : typed)), 0, ct);
            return put.Ok ? new SavedConnection(made, put.Value) : DoorErrors.Of(put);
        }

        var got = await GetAsync(access, id, ct, vaultOnly: true);
        if (!got.Ok) return got.Error!;
        var (before, version, _) = got.Value;
        if (version != input.Version) return DoorErrors.Of(DoorFailure.Conflict);

        var next = value with { Id = id };
        var secret = Merge(before.Secret, typed, input.ForgetSecret || input.AskEachTime || !before.Connection.SameTarget(next));
        var trusted = before.Connection.SamePlace(next) ? before.Connection : null;
        // the item the person chose in the vault belongs to the target (decision 11): kept while the target is the same, dropped with a changed one like the stored secret
        next = next with { HostKey = trusted?.HostKey, CertFingerprint = trusted?.CertFingerprint, VaultItem = before.Connection.SameTarget(next) ? before.Connection.VaultItem : null };
        var saved = await doors.PutEntryAsync(access, ConnectionJson.KeyOf(id), ConnectionJson.Write(new StoredConnection(next, secret)), version, ct);
        return saved.Ok ? new SavedConnection(id, saved.Value) : DoorErrors.Of(saved);
    }

    /// <summary>Writes a changed entry with the version read; a quick connection (<see cref="QuickVersion"/>) is replaced in the server's memory instead and never reaches the vault.</summary>
    private async Task<DoorResult<long>> PutAsync(JulOsAccess access, Guid id, StoredConnection value, long version, CancellationToken ct)
    {
        if (version == QuickVersion) { quick?.Replace(access.Sub, id, value); return new DoorResult<long>(QuickVersion); }
        return await doors.PutEntryAsync(access, ConnectionJson.KeyOf(id), ConnectionJson.Write(value), version, ct);
    }

    /// <summary>What is stored after a change: what was typed now wins field by field; with <paramref name="drop"/> only what was typed now stays.</summary>
    internal static ConnectionSecret Merge(ConnectionSecret stored, ConnectionSecret typed, bool drop)
    {
        var keep = drop ? ConnectionSecret.None : stored;
        return new ConnectionSecret(typed.Password.Length > 0 ? typed.Password : keep.Password, typed.PrivateKey.Length > 0 ? typed.PrivateKey : keep.PrivateKey, typed.Passphrase.Length > 0 ? typed.Passphrase : keep.Passphrase);
    }

    /// <summary>
    /// "Move up" / "Move down": swaps the connection with its neighbour in its group (<see cref="ConnectionOrder.Move"/>). Only the person's own connections are in the list it works on, so another person's is not found. Each changed entry is read again and
    /// written with the version just read (only its position changes), so the secrets and a change made elsewhere meanwhile stay.
    /// </summary>
    public async ValueTask<Result<None>> MoveAsync(JulOsAccess access, Guid id, int direction, CancellationToken ct)
    {
        var list = await ListAsync(access, ct);
        if (!list.Ok) return list.Error!;
        var changes = ConnectionOrder.Move(list.Value.Connections, id, direction);
        if (changes is null) return Error.NotFound();
        foreach (var (target, position) in changes)
        {
            var done = false;
            for (var attempt = 0; attempt < TrustTries && !done; attempt++)
            {
                var got = await GetAsync(access, target, ct, vaultOnly: true);
                if (!got.Ok) return got.Error!;
                var (stored, version, _) = got.Value;
                if (stored.Connection.Position == position) { done = true; break; }
                var put = await doors.PutEntryAsync(access, ConnectionJson.KeyOf(target), ConnectionJson.Write(new StoredConnection(stored.Connection with { Position = position }, stored.Secret)), version, ct);
                if (put.Ok) done = true;
                else if (put.Failure != DoorFailure.Conflict) return DoorErrors.Of(put);
            }
            if (!done) return DoorErrors.Of(DoorFailure.Conflict);
        }
        return new None();
    }

    public async ValueTask<Result<None>> DeleteAsync(JulOsAccess access, Guid id, CancellationToken ct)
    {
        for (var attempt = 0; attempt < 2; attempt++)
        {
            var read = await doors.GetEntryAsync(access, ConnectionJson.KeyOf(id), ct);
            if (!read.Ok) return DoorErrors.Of(read);
            var deleted = await doors.DeleteEntryAsync(access, ConnectionJson.KeyOf(id), read.Value!.Version, ct);
            if (deleted.Ok) return new None();
            if (deleted.Failure != DoorFailure.Conflict) return DoorErrors.Of(deleted);
        }
        return DoorErrors.Of(DoorFailure.Conflict);
    }

    /// <summary>
    /// Remembers what the person trusted at a connection: the host key of a terminal or the certificate of a picture connection (trust on first use; the person may also replace it after a warning). Only that field changes, read again and written with the
    /// version just read, so a change that came in between (a save of the form) is not lost: it tries again.
    /// </summary>
    public async ValueTask<Result<None>> RememberTrustAsync(JulOsAccess access, Guid id, TrustKind kind, string fingerprint, CancellationToken ct)
    {
        for (var attempt = 0; attempt < TrustTries; attempt++)
        {
            var got = await GetAsync(access, id, ct);
            if (!got.Ok) return got.Error!;
            var (stored, version, _) = got.Value;
            if (kind == TrustKind.HostKey && stored.Connection.Kind != ConnectionKinds.Ssh || kind == TrustKind.Certificate && stored.Connection.Kind == ConnectionKinds.Ssh)
                return Error.Invalid("connections.trust_kind", "This kind of connection has no such trust.");
            var c = kind == TrustKind.HostKey ? stored.Connection with { HostKey = fingerprint } : stored.Connection with { CertFingerprint = fingerprint };
            var put = await PutAsync(access, id, new StoredConnection(c, stored.Secret), version, ct);
            if (put.Ok) return new None();
            if (put.Failure != DoorFailure.Conflict) return DoorErrors.Of(put);
        }
        return DoorErrors.Of(DoorFailure.Conflict);
    }

    /// <summary>
    /// Remembers which item of the person's Vaultwarden belongs to a connection (null or empty forgets it). Only that field changes, read again and written with the version just read, as <see cref="RememberTrustAsync"/> does. The id is only a pointer; it is
    /// checked to be a UUID, and the server never reads the item itself (decision 8).
    /// </summary>
    public async ValueTask<Result<None>> RememberVaultItemAsync(JulOsAccess access, Guid id, string? item, CancellationToken ct)
    {
        var clean = string.IsNullOrEmpty(item) ? null : ConnectionRules.VaultItemId(item);
        if (!string.IsNullOrEmpty(item) && clean is null) return Error.Invalid("connections.vault_item", "The item is not valid.");
        for (var attempt = 0; attempt < TrustTries; attempt++)
        {
            var got = await GetAsync(access, id, ct);
            if (!got.Ok) return got.Error!;
            var (stored, version, _) = got.Value;
            if (stored.Connection.VaultItem == clean) return new None();
            var put = await PutAsync(access, id, new StoredConnection(stored.Connection with { VaultItem = clean }, stored.Secret), version, ct);
            if (put.Ok) return new None();
            if (put.Failure != DoorFailure.Conflict) return DoorErrors.Of(put);
        }
        return DoorErrors.Of(DoorFailure.Conflict);
    }

    /// <summary>
    /// Keeps what the session's menu changed (sound and speed for RDP, resolution for RDP and VNC; null fields stay). Only these fields change, read again and written with the version just read, as <see cref="RememberTrustAsync"/> does.
    /// A field the kind does not have is refused (<c>connections.setting_kind</c>).
    /// </summary>
    public async ValueTask<Result<None>> ChangeSessionSettingsAsync(JulOsAccess access, SessionSettingsInput change, CancellationToken ct)
    {
        for (var attempt = 0; attempt < TrustTries; attempt++)
        {
            var got = await GetAsync(access, change.Connection, ct);
            if (!got.Ok) return got.Error!;
            var (stored, version, _) = got.Value;
            var next = Apply(stored.Connection, change);
            if (next is null) return Error.Invalid("connections.setting_kind", "This kind of connection has no such setting.");
            if (next == stored.Connection) return new None();
            var put = await PutAsync(access, change.Connection, new StoredConnection(next, stored.Secret), version, ct);
            if (put.Ok) return new None();
            if (put.Failure != DoorFailure.Conflict) return DoorErrors.Of(put);
        }
        return DoorErrors.Of(DoorFailure.Conflict);
    }

    /// <summary>The connection with the changed settings, or null when a setting does not belong to its kind (sound and speed: RDP; resolution: not a terminal).</summary>
    internal static Connection? Apply(Connection c, SessionSettingsInput change)
    {
        var rdp = c.Kind == ConnectionKinds.Rdp;
        if ((change.Sound is not null || change.Performance is not null) && !rdp) return null;
        if (change.Resolution is not null && c.Kind == ConnectionKinds.Ssh) return null;
        return c with { Sound = change.Sound ?? c.Sound, Performance = change.Performance ?? c.Performance, Resolution = change.Resolution ?? c.Resolution };
    }
}

/// <summary>What is remembered at a connection's first use: the key of an SSH host, or the certificate of an RDP or VNC target.</summary>
public enum TrustKind { HostKey, Certificate }

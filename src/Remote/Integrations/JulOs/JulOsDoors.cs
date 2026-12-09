using System.Text.Json.Nodes;
using Base.Core;

namespace Remote.Integrations.JulOs;

/// <summary>Where and as whom a call to JulOS goes: the address of JulOS, the connect key (a secret: never logged, never shown), the <c>sub</c> JulOS knows the person by, and the rights the key holds.</summary>
public sealed record JulOsAccess(string BaseUrl, string Key, string Sub, IReadOnlyList<string> Scopes)
{
    public bool Has(string scope) => Scopes.Contains(scope, StringComparer.Ordinal);

    /// <summary>The key never appears in a log line or a message by accident.</summary>
    public override string ToString() => $"JulOsAccess({BaseUrl})";
}

/// <summary>Why a call to JulOS did not give what was asked (what their error codes and statuses mean to this app).</summary>
public enum DoorFailure
{
    None,
    /// <summary>401: no or a wrong key, or the key lacks the right.</summary>
    Denied,
    /// <summary>404 <c>unknown_person</c>: the sub is unknown or the person is blocked.</summary>
    UnknownPerson,
    /// <summary>404 <c>not_found</c>.</summary>
    NotFound,
    /// <summary>409 <c>conflict</c>: someone changed the entry; <see cref="DoorResult{T}.CurrentVersion"/> is its version now.</summary>
    Conflict,
    /// <summary>409 <c>full</c>: the room of the app in the vault is used up.</summary>
    Full,
    /// <summary>413: the value is over 64 KiB.</summary>
    TooLarge,
    /// <summary>409 <c>no_agent</c>.</summary>
    NoAgent,
    /// <summary>409 <c>agent_offline</c>.</summary>
    AgentOffline,
    /// <summary>429: too many requests (JulOS's <c>busy</c> or <c>rate_limited</c>, or too many wrong keys).</summary>
    Busy,
    /// <summary>504 <c>agent_timeout</c>.</summary>
    AgentTimeout,
    /// <summary>A 400 or an answer this app did not expect (a bug on one side), or one that was too large.</summary>
    BadExchange,
    /// <summary>JulOS did not answer in time, could not be reached or answered with a server error.</summary>
    Unavailable,
}

/// <summary>An answer of a door: the value or the reason. <see cref="Code"/> is the code JulOS sent (for the history, never shown to the person as it is).</summary>
public readonly record struct DoorResult<T>(T? Value, DoorFailure Failure = DoorFailure.None, string? Code = null, long? CurrentVersion = null)
{
    public bool Ok => Failure == DoorFailure.None;

    public static implicit operator DoorResult<T>(T value) => new(value);
    public static DoorResult<T> Fail(DoorFailure failure, string? code = null, long? version = null) => new(default, failure, code, version);
}

/// <summary>One entry of the vault as the list gives it.</summary>
public sealed record VaultEntryInfo(string Key, long Version, int Size, DateTimeOffset Updated);

/// <summary>One entry of the vault with its value (JSON as stored).</summary>
public sealed record VaultDocument(string Key, long Version, DateTimeOffset Updated, JsonNode? Value);

/// <summary>What the agent of a machine says of itself (HOSTS-DOOR.md).</summary>
public sealed record HostAgent(bool Online, string? Version, string? Platform, string? Kind, IReadOnlyList<string> Caps, DateTimeOffset? LastSeen);

/// <summary>One machine of the person, as JulOS lists it. <see cref="Agent"/> is null for a machine without an agent.</summary>
public sealed record HostRow(Guid Id, string Name, string? Hostname, string? Os, HostAgent? Agent);

/// <summary>A request to the agent of a machine (AGENT-DOOR.md): <see cref="Path"/> starts with <c>/v1/</c>.</summary>
public sealed record AgentRequest(string Method, string Path, JsonNode? Body = null, int TimeoutSeconds = 30);

/// <summary>What the agent answered: its own status and body, whatever they are.</summary>
public sealed record AgentReply(int Status, JsonNode? Body);

/// <summary>
/// The three doors of JulOS this app uses (docs/VAULT.md, HOSTS-DOOR.md, AGENT-DOOR.md), all behind the connect key and the person's sub. An interface so the logic and its tests never touch a network.
/// A call never throws for what JulOS answers: it returns a <see cref="DoorResult{T}"/>.
/// </summary>
public interface IJulOsDoors
{
    Task<DoorResult<IReadOnlyList<VaultEntryInfo>>> ListEntriesAsync(JulOsAccess access, CancellationToken ct);
    Task<DoorResult<VaultDocument>> GetEntryAsync(JulOsAccess access, string key, CancellationToken ct);

    /// <summary><paramref name="version"/> 0 creates, N replaces only at version N. Gives the new version.</summary>
    Task<DoorResult<long>> PutEntryAsync(JulOsAccess access, string key, JsonNode value, long version, CancellationToken ct);

    Task<DoorResult<bool>> DeleteEntryAsync(JulOsAccess access, string key, long version, CancellationToken ct);
    Task<DoorResult<IReadOnlyList<HostRow>>> ListHostsAsync(JulOsAccess access, CancellationToken ct);

    /// <summary>Nothing in the app uses this yet (the display part will, for the agent of a machine); it is here so the one client is complete.</summary>
    Task<DoorResult<AgentReply>> RequestAgentAsync(JulOsAccess access, Guid hostId, AgentRequest request, CancellationToken ct);
}

/// <summary>Finds the access of a person: the key of the connection to JulOS and their sub (<see cref="Result{T}"/> with <c>julos.missing</c> when there is none).</summary>
public interface IJulOsLink
{
    ValueTask<Result<JulOsAccess>> OpenAsync(Guid userId, CancellationToken ct);
}

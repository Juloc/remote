using Base.Core;
using Remote.Integrations.JulOs;

namespace Remote.Connections;

/// <summary>What a failed call to JulOS is to the person: one code each, with a text in both languages (<c>err.&lt;code&gt;</c>). The message is English and never carries what JulOS sent.</summary>
public static class DoorErrors
{
    public static Error Of<T>(DoorResult<T> result) => Of(result.Failure);

    public static Error Of(DoorFailure failure) => failure switch
    {
        DoorFailure.Denied => new(ErrorKind.Unavailable, "julos.denied", "JulOS does not accept the key of this app. Connect JulOS again in the settings."),
        DoorFailure.UnknownPerson => new(ErrorKind.Unavailable, "julos.unknown_person", "JulOS does not know this person."),
        DoorFailure.NotFound => Error.NotFound("connections.not_found", "This connection does not exist."),
        DoorFailure.Conflict => Error.Conflict("connections.conflict", "The connection was changed elsewhere."),
        DoorFailure.Full => Error.Conflict("connections.full", "There is no room left for connections in JulOS."),
        DoorFailure.TooLarge => new(ErrorKind.TooLarge, "connections.too_large", "The connection is too large to save."),
        DoorFailure.Busy => new(ErrorKind.TooMany, "julos.busy", "JulOS is busy. Try again in a moment.", RetryAfter: 5),
        DoorFailure.NoAgent => Error.Conflict("agent.none", "This machine has no agent."),
        DoorFailure.AgentOffline => Error.Conflict("agent.offline", "The agent of this machine is not connected."),
        DoorFailure.AgentTimeout => new(ErrorKind.GatewayTimeout, "agent.timeout", "The agent did not answer in time."),
        DoorFailure.BadExchange => new(ErrorKind.BadGateway, "julos.bad_answer", "JulOS gave an answer this app does not understand."),
        _ => new(ErrorKind.Unavailable, "julos.unavailable", "JulOS cannot be reached."),
    };

    public static Error Unreadable() => Error.Conflict("connections.unreadable", "This connection was saved by another version of the app and cannot be changed here.");
}

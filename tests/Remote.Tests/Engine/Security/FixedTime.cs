namespace Remote.Tests.Engine.SecurityTests;

// A clock that stands still, for the one place where the client reads the time.
internal sealed class FixedTime(DateTimeOffset now) : TimeProvider
{
    public override DateTimeOffset GetUtcNow() => now;
}

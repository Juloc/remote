using Remote.Integrations.Display;

namespace Remote.Sessions;

/// <summary>
/// Who may take a kept session? The rule stands in three layers: the owner (<c>ScreenRelay.FindKept</c> and the resume check "belongs to the person"), a one-time ticket bound to the person, the session of the app that asked and this rule.
/// The owner's decision of 2026-11-24 (moved from JulOS): no second factor when taking, on no device. One limit stays: a session that is being <b>watched elsewhere</b> is never taken silently; it is taken without a question only when nobody
/// watches, or when it is the same app session that had it last (a reload whose old socket is not yet seen as gone). Otherwise the page asks "bring it here?" and sends <c>confirm</c> only then.
/// </summary>
public static class KeptTakeRule
{
    public static bool Allows(Guid appSession, ScreenRelay.KeptSession kept, bool confirmed) =>
        kept.UnwatchedSince is not null || kept.AppSession == appSession || confirmed;
}

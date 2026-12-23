using System.Text.Json;
using Base.Accounts;
using Base.Core;
using Base.Service;
using Base.Web.Settings;
using Remote.Connections;
using Remote.Integrations.JulOs;

namespace Remote.Sessions;

/// <summary>The connection whose machine is to be allowed.</summary>
public sealed record AllowTargetBody(Guid Connection);

/// <summary>
/// "Allow this machine" on the message that its address lies in the server's own networks (decision 24): puts the machine of the person's own connection on the list of the settings, by its name when it has one, so it
/// holds over a restart. Only for whoever may change the installation; the server itself stays closed (<see cref="OwnTargets"/>).
/// </summary>
[ServiceEndpoint("POST", "/api/remote/allow-target", MaxBody = 1024)]
[NoTool("it opens a network (TOOL-04)")]
public sealed class AllowTarget(IJulOsLink link, ConnectionBook book, SettingsStore store, SettingRules rules, SessionSettings settings) : Service<AllowTargetBody, None>
{
    public override ServiceInfo Info => new(Op.Execute, BasePermissions.Settings, Area.Admin) { Danger = Danger.Dangerous };

    protected override Error? Validate(AllowTargetBody input)
    {
        var v = new Validator();
        if (input.Connection == Guid.Empty) v.Fail("connection", Validator.Required);
        return v.Error;
    }

    protected override async ValueTask<Result<None>> Run(Call<AllowTargetBody> c)
    {
        var access = await link.OpenAsync(c.UserId, c.Ct);
        if (!access.Ok) return access.Error!;
        var stored = await book.OpenAsync(access.Value, c.In.Connection, c.Ct);
        if (!stored.Ok) return stored.Error!;
        var host = await book.AddressOfAsync(access.Value, stored.Value.Connection, c.Ct);
        if (!host.Ok) return host.Error!;
        var entry = OwnTargets.Clean(host.Value.Trim('[', ']'));
        if (await settings.IsClosedAsync(entry, c.Ct)) return Refused;
        var now = await store.GetInstanceAsync(c.Ct);
        var lines = now.TryGetValue(SessionSettingRules.OwnNetworks, out var json) ? JsonSerializer.Deserialize<List<string>>(json) ?? [] : [];
        if (lines.Contains(entry, StringComparer.OrdinalIgnoreCase)) return Refused;          // it is allowed already: what it leads to is the server itself
        lines.Add(entry);
        // the same rule as the settings page: an address that can never be a target is refused there as here
        var rule = rules.Find(SettingScope.Instance, SessionSettingRules.OwnNetworks)!;
        if (rule.Normalize(JsonSerializer.SerializeToElement(lines)) is not { } saved) return Refused;
        await store.SetInstanceAsync(SessionSettingRules.OwnNetworks, saved, c.Ct);
        settings.Forget();
        return default(None);
    }

    private static Error Refused => Error.Conflict("session.never_allowed", "This address can not be allowed.");
}

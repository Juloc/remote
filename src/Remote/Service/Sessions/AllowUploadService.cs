using Base.Accounts;
using Base.Core;
using Base.Service;
using Base.Web.Settings;

namespace Remote.Sessions;

/// <summary>
/// "Switch on" in the files menu when sending files to a computer is off (the setting "Send files to the host"): the same switch as on the settings page, for whoever may change the installation, where it is missed.
/// It only switches on; off is on the settings page.
/// </summary>
[ServiceEndpoint("POST", "/api/remote/allow-upload", MaxBody = 1024)]
[NoTool("writing to a computer for the AI is not part of this (TOOL-04)")]
public sealed class AllowUpload(SettingsStore store, SessionSettings settings) : Service<None, None>
{
    public override ServiceInfo Info => new(Op.Execute, BasePermissions.Settings, Area.Admin) { Danger = Danger.Dangerous };

    protected override async ValueTask<Result<None>> Run(Call<None> c)
    {
        await store.SetInstanceAsync(SessionSettingRules.TerminalUpload, "true", c.Ct);
        settings.Forget();
        return default(None);
    }
}

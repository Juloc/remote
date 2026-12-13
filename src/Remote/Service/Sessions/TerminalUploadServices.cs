using Base.Core;
using Base.Service;
using Remote.Connections;
using Remote.Integrations.Ssh;

namespace Remote.Sessions;

/// <summary>
/// The step before an upload through a terminal (docs/PARITY-0.37.md, "Terminal upload with second-factor approval"): putting a file on a host is a step that reaches beyond the app, so it needs the person to confirm it is them within the last
/// five minutes (AUTH-15). The service does nothing itself; it DECLARES the step-up (<see cref="Purpose"/>), so the framework refuses it with <c>stepup.needed</c> before anything runs, and the page leads the person to the confirm page of the base
/// (<c>/confirm?purpose=terminal.upload</c>) and asks again. The page asks it before every file of an upload; the relay of the terminal asks base again at every begin (<c>ReadStepUp</c>, see <see cref="SessionDoors"/>), so a page that skips the
/// question still cannot write a file. The setting "Terminal upload" stays the administrator's switch and is checked first: with it off, nobody is asked to confirm for nothing.
/// </summary>
[ServiceEndpoint("POST", "/api/remote/terminal-upload", MaxBody = 256)]
[NoTool("it opens the way to put a file on a host: a step the person confirms themselves (AUTH-15, TOOL-04)")]
public sealed class AllowTerminalUpload(SshRelay terminals) : Service<None, None>
{
    /// <summary>What the confirm page names (words: <c>stepup.for.terminal.upload</c>).</summary>
    public const string Purpose = "terminal.upload";

    public const string Off = "session.upload_off";

    public override ServiceInfo Info => new(Op.Execute, RemotePermissions.Use) { StepUp = Purpose };

    // the framework checks the input before it asks for a proof, so a switch that is off says so at once and nobody confirms for nothing
    protected override Error? Validate(None input) => terminals.UploadEnabled ? null : Error.Forbidden(Off, "Uploading through a terminal is off.");

    protected override ValueTask<Result<None>> Run(Call<None> c) => ValueTask.FromResult<Result<None>>(new None());
}

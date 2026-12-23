using Base.Core;

namespace Remote.Sessions;

/// <summary>What happens when something with the name is already in the target folder.</summary>
public static class CopyConflicts
{
    public const string Ask = "ask", KeepBoth = "keepBoth", Replace = "replace";

    public static bool Valid(string conflict) => conflict is Ask or KeepBoth or Replace;
}

/// <summary>The stable codes of a copy and of an upload into a folder (texts: <c>err.&lt;code&gt;</c>).</summary>
public static class CopyCodes
{
    public const string Exists = "files.exists", ExistsKind = "files.exists_kind", IntoItself = "files.into_itself", BadName = "files.bad_name", NotFolder = "files.not_folder", Busy = "files.copy_busy", Gone = "files.copy_gone",
        ReadFailed = "files.read_failed", WriteFailed = "files.write_failed", Length = "files.length", TooBig = "files.copy_too_big", TooManyEntries = "files.too_many_entries", TooDeep = "files.too_deep", Timeout = "files.timeout",
        UploadTooBig = "files.upload_too_big", LengthNeeded = "files.length_needed", Off = "session.upload_off";
}

/// <summary>Copy <paramref name="Path"/> of the connection <paramref name="From"/> into the folder <paramref name="Folder"/> of the connection <paramref name="To"/>.</summary>
public sealed record StartCopyInput(Guid From, string Path, Guid To, string Folder, string? Conflict = null)
{
    public string Mode => string.IsNullOrEmpty(Conflict) ? CopyConflicts.Ask : Conflict;

    public Error? Check()
    {
        var v = new Validator();
        if (string.IsNullOrEmpty(Path)) v.Fail("path", Validator.Required);
        if (!CopyConflicts.Valid(Mode)) v.Fail("conflict", Validator.NotValid);
        return v.Error;
    }
}

public sealed record CopyStarted(Guid Id);

public sealed record CopyRef(Guid Id);

/// <summary>
/// Where a copy stands. <paramref name="State"/> is running, done, failed or cancelled; the totals are null while the source is still being looked through. <paramref name="Links"/> are links that were not followed, <paramref name="Skipped"/> what
/// could not be read or has a name no file may have. <paramref name="Placed"/> is the name it got in the target folder (a numbered one for keepBoth). <paramref name="Name"/> is what is copied, <paramref name="ErrorName"/> the name the error is about, <paramref name="PartLeft"/> a part file that could not be removed.
/// </summary>
public sealed record CopyState(Guid Id, string State, string Name, int Files, int? TotalFiles, long Bytes, long? TotalBytes, int Links, int Skipped, string? Error, string? ErrorName, string? PartLeft, string? Placed = null);

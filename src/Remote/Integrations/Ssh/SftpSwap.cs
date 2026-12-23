namespace Remote.Integrations.Ssh;

/// <summary>
/// Puts a whole part file in the place of an existing file, for every way that writes to a computer (decision 40): in one step where the computer can, else the old file steps aside and comes back when the new one cannot take its place.
/// The old file is never deleted before the new one stands under its name. <c>left</c> is told the path under which the old file stays when it could not be removed or brought back.
/// </summary>
public static class SftpSwap
{
    public static void Run(Func<string, string, bool> tryReplace, Action<string, string> rename, Action<string> delete, string part, string final, string aside, Action<string> left)
    {
        if (tryReplace(part, final)) return;
        rename(final, aside);
        try { rename(part, final); }
        catch
        {
            try { rename(aside, final); }
            catch (Exception) { left(aside); }      // the old file lives on under this name
            throw;
        }
        try { delete(aside); }
        catch (Exception) { left(aside); }
    }
}

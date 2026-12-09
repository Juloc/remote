using Base.Service;
using Base.Ui;

namespace Remote;

/// <summary>The start of the app is the list of the connections: the person who opens "/" is led there.</summary>
[Page("/", Permissions.Session)]
public sealed class HomePage : Page
{
    public override ValueTask Load(PageContext c)
    {
        c.Redirect("/connections");
        return ValueTask.CompletedTask;
    }

    public override void Define(PageBody page) { }
}

using Base.Accounts;
using Base.Core;
using Base.Service;
using Microsoft.Extensions.DependencyInjection;

namespace Remote.Tests.Sessions;

/// <summary>An administrator blocks a person, through the service the page uses.</summary>
internal static class Blocking
{
    public static async Task BlockAsync(AppKit kit, Guid person)
    {
        var admin = await kit.AddPersonAsync("Blocking Admin", Base.Accounts.Roles.Admin);
        Caller? caller;
        await using (var first = kit.App.Services.CreateAsyncScope())
        {
            var reader = first.ServiceProvider.GetRequiredService<RequestScope>();
            reader.Enter();
            caller = await reader.ResolveCallerAsync(admin.Token, default);
        }
        await using var scope = kit.App.Services.CreateAsyncScope();
        var request = scope.ServiceProvider.GetRequiredService<RequestScope>();
        request.Enter();
        request.UseCaller(caller! with { Via = Via.Browser });
        var done = await request.Run(scope.ServiceProvider.GetRequiredService<BlockPerson>(), new BlockInput(person, true), default);
        Assert.True(done.Ok, done.Ok ? "" : done.Error!.Code);
    }
}

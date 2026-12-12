using Microsoft.AspNetCore.Http;
using Base.Ui;
using Remote.Connections;

namespace Remote.Tests.Connections;

/// <summary>The new-connection page after a wrong save: the form must come back as the same form of the same kind, with what was typed (user test 2026-12-12, fault 2).</summary>
public class ConnectionNewPageTests
{
    private static FormData Posted(params (string, string)[] fields) =>
        new(new FormCollection(fields.ToDictionary(f => f.Item1, f => new Microsoft.Extensions.Primitives.StringValues(f.Item2))));

    [Fact]
    public void A_failed_save_keeps_the_kind_of_the_form()
    {
        var form = Posted(("kind", "ssh"), ("name", new string('x', 120)), ("address", "192.0.2.5"));
        Assert.Equal("ssh", ConnectionForm.KindOf(null, form));          // the address of the post has no kind, the form has
        Assert.Equal("vnc", ConnectionForm.KindOf("vnc", form));         // the address wins when it names one
        Assert.Equal("", ConnectionForm.KindOf("", Posted(("kind", "nonsense"))));
    }

    [Fact]
    public void The_form_posts_to_an_address_with_its_kind_and_machine()
    {
        var host = Guid.NewGuid();
        Assert.Equal("/connections/new?kind=rdp", ConnectionNewPage.ActionOf("rdp", null));
        Assert.Equal($"/connections/new?kind=ssh&host={host}", ConnectionNewPage.ActionOf("ssh", host));
    }

    [Fact]
    public void The_name_that_is_too_long_is_named_at_the_name_field()
    {
        var input = ConnectionForm.Read(Posted(("kind", "ssh"), ("name", new string('x', 120)), ("address", "192.0.2.5"), ("port", "22")), null, 0);
        Assert.Equal("too_long", input.Clean().Check.Error!.Fields!["name"]);
    }
}

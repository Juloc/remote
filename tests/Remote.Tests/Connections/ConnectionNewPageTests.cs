using Microsoft.AspNetCore.Http;
using Base.Ui;
using Remote.Connections;

namespace Remote.Tests.Connections;

/// <summary>The one form of a new connection (decision 18): the kind is its first field, RDP is the default, <c>?kind=</c> preselects, and a wrong save shows the same form with the same kind and what was typed (user test 2026-12-12, faults 1 and 2).</summary>
public class ConnectionNewPageTests
{
    private static FormData Posted(params (string, string)[] fields) =>
        new(new FormCollection(fields.ToDictionary(f => f.Item1, f => new Microsoft.Extensions.Primitives.StringValues(f.Item2))));

    [Fact]
    public void The_kind_is_rdp_unless_the_address_or_the_form_names_another()
    {
        Assert.Equal("rdp", ConnectionForm.KindOf(null, FormData.Empty));
        Assert.Equal("rdp", ConnectionForm.KindOf("nonsense", FormData.Empty));
        Assert.Equal("ssh", ConnectionForm.KindOf("ssh", FormData.Empty));          // ?kind= preselects
        Assert.Equal("vnc", ConnectionForm.KindOf("vnc", FormData.Empty));
    }

    [Fact]
    public void A_failed_save_keeps_the_kind_the_person_chose()
    {
        var form = Posted(("kind", "ssh"), ("name", new string('x', 120)), ("address", "192.0.2.5"));
        Assert.Equal("ssh", ConnectionForm.KindOf(null, form));
        Assert.Equal("ssh", ConnectionForm.KindOf("vnc", form));                   // the choice in the form wins over the address, which only preselected
        Assert.Equal("vnc", ConnectionForm.KindOf("vnc", Posted(("kind", "nonsense"))));
    }

    [Fact]
    public void The_form_posts_to_the_page_with_the_machine_only()
    {
        var host = Guid.NewGuid();
        Assert.Equal("/connections/new", ConnectionNewPage.ActionOf(null));
        Assert.Equal($"/connections/new?host={host}", ConnectionNewPage.ActionOf(host));
    }

    [Fact]
    public void The_name_that_is_too_long_is_named_at_the_name_field()
    {
        var input = ConnectionForm.Read(Posted(("kind", "ssh"), ("name", new string('x', 120)), ("address", "192.0.2.5"), ("port", "22")), null, 0);
        Assert.Equal("too_long", input.Clean().Check.Error!.Fields!["name"]);
    }

    [Fact]
    public void The_server_rejects_fields_of_another_kind()
    {
        // a form without script posts every field: a value in a field of another kind is told as wrong at that field, not dropped
        var rdpWithTerminalFields = ConnectionForm.Read(Posted(("kind", "rdp"), ("name", "Office"), ("address", "192.0.2.5"), ("workDir", "~/x"), ("command", "htop"), ("keepAlive", "1"), ("privateKey", "x")), null, 0);
        var fields = rdpWithTerminalFields.Clean().Check.Error!.Fields!;
        Assert.Equal(["command", "keepAlive", "privateKey", "workDir"], fields.Keys.OrderBy(k => k).ToArray());

        var sshWithDesktopFields = ConnectionForm.Read(Posted(("kind", "ssh"), ("name", "Box"), ("address", "192.0.2.6"), ("domain", "CORP"), ("driveShare", "1"), ("layout", "de"), ("program", "shell")), null, 0);
        Assert.Equal(["domain", "driveShare"], sshWithDesktopFields.Clean().Check.Error!.Fields!.Keys.OrderBy(k => k).ToArray());

        var vncWithDomain = ConnectionForm.Read(Posted(("kind", "vnc"), ("name", "Screen"), ("address", "192.0.2.7"), ("domain", "CORP")), null, 0);
        Assert.Equal("domain", vncWithDomain.Clean().Check.Error!.Fields!.Keys.Single());
    }

    [Fact]
    public void The_defaults_a_form_without_script_always_posts_are_no_fault()
    {
        // layout and program are selects: they are posted whatever the kind is
        var ssh = ConnectionForm.Read(Posted(("kind", "ssh"), ("name", "Box"), ("address", "192.0.2.6"), ("layout", "de"), ("program", "shell"), ("port", "")), null, 0);
        Assert.True(ssh.Clean().Check.Ok);
        Assert.Equal(22, ssh.Clean().Value.Port);       // an empty port is the kind's own
        var rdp = ConnectionForm.Read(Posted(("kind", "rdp"), ("name", "Office"), ("address", "192.0.2.5"), ("program", "shell"), ("port", "")), null, 0);
        Assert.Equal(3389, rdp.Clean().Value.Port);
    }

    [Fact]
    public void The_form_no_longer_holds_sound_speed_or_resolution()
    {
        // decision 19: the form posts none of them, so a new connection starts with sound on, speed off, resolution like the window
        var input = ConnectionForm.Read(Posted(("kind", "rdp"), ("name", "Office"), ("address", "192.0.2.5"), ("sound", "0"), ("performance", "1"), ("resolution", "1920x1080")), null, 0);
        var value = input.Clean().Value;
        Assert.True(value.Sound);
        Assert.False(value.Performance);
        Assert.Equal("", value.Resolution);
    }
}

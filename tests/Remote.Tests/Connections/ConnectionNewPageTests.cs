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
        Assert.True(ssh.Clean().Check.Ok);                  // the posted picture group of a form without script is dropped for a terminal
        Assert.Equal(22, ssh.Clean().Value.Port);       // an empty port is the kind's own
        var rdp = ConnectionForm.Read(Posted(("kind", "rdp"), ("name", "Office"), ("address", "192.0.2.5"), ("program", "shell"), ("port", "")), null, 0);
        Assert.Equal(3389, rdp.Clean().Value.Port);
    }

    [Fact]
    public void The_form_holds_sound_speed_and_resolution_of_a_desktop()
    {
        // decision 22: they are fields again, and they are what the session menu stores
        var on = ConnectionForm.Read(Posted(("kind", "rdp"), ("name", "Office"), ("address", "192.0.2.5"), ("sound", "1"), ("performance", "1"), ("resolution", "1920x1080")), null, 0).Clean().Value;
        Assert.Equal((true, true, "1920x1080"), (on.Sound, on.Performance, on.Resolution));
        var off = ConnectionForm.Read(Posted(("kind", "rdp"), ("name", "Office"), ("address", "192.0.2.5"), ("resolution", "")), null, 0).Clean().Value;
        Assert.Equal((false, false, ""), (off.Sound, off.Performance, off.Resolution));       // an unchecked box is not posted
    }

    [Fact]
    public void A_screen_takes_a_resolution_but_a_terminal_and_the_input_reject_the_desktop_only_settings()
    {
        var vnc = ConnectionForm.Read(Posted(("kind", "vnc"), ("name", "Screen"), ("address", "192.0.2.7"), ("sound", "1"), ("resolution", "1600x900")), null, 0);
        Assert.True(vnc.Clean().Check.Ok);                  // the checked sound of the RDP group in a form without script is no fault of a screen
        Assert.Equal(("1600x900", false), (vnc.Clean().Value.Resolution, vnc.Clean().Value.Sound));
        var ssh = ConnectionForm.Read(Posted(("kind", "ssh"), ("name", "Box"), ("address", "192.0.2.6"), ("program", "shell"), ("sound", "1"), ("resolution", "1920x1080"), ("performance", "1")), null, 0);
        Assert.True(ssh.Clean().Check.Ok);                  // the posted picture group of a form without script is dropped for a terminal
        // the input itself says no to a terminal with any of the three, and to a screen with sound or speed
        var term = new ConnectionInput(null, 0, "Box", "ssh", Address: "192.0.2.6");
        Assert.Equal("resolution", (term with { Resolution = "1920x1080" }).Clean().Check.Error!.Fields!.Keys.Single());
        Assert.Equal("sound", (term with { Sound = true }).Clean().Check.Error!.Fields!.Keys.Single());
        Assert.Equal("performance", (term with { Performance = true }).Clean().Check.Error!.Fields!.Keys.Single());
        var screen = new ConnectionInput(null, 0, "Screen", "vnc", Address: "192.0.2.7");
        Assert.Equal("sound", (screen with { Sound = false }).Clean().Check.Error!.Fields!.Keys.Single());
        Assert.True((screen with { Resolution = "1280x720" }).Clean().Check.Ok);
    }
}

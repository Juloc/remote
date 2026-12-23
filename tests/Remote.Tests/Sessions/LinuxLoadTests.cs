using Remote.Sessions;

namespace Remote.Tests.Sessions;

/// <summary>The load of a Linux machine out of the answer of <see cref="LinuxLoad.Command"/>: foreign text.</summary>
public class LinuxLoadTests
{
    private const string Good = """
        #stat
        cpu  1000 0 500 8000 100 0 0 0 0 0
        cpu  1030 0 520 8040 110 0 0 0 0 0
        #cores
        8
        #mem
        MemTotal:       22020096 kB
        MemFree:         1000000 kB
        MemAvailable:   10485760 kB
        #df
        Filesystem     Type     1024-blocks      Used Available Capacity Mounted on
        udev           devtmpfs    11000000         0  11000000       0% /dev
        /dev/sda1      ext4       154140672 123731968  23000000      85% /
        /dev/sda1      ext4       154140672 123731968  23000000      85% /var/snap here
        tmpfs          tmpfs        2202012      1000   2201012       1% /run
        /dev/loop3     squashfs      100000    100000         0     100% /snap/core/1
        overlay        overlay    154140672 123731968  23000000      85% /var/lib/docker/overlay2/x/merged
        /dev/sdd1      ext4       154140672 123731968  23000000      85% /config
        /dev/sdc2      ext4       154140672 123731968  23000000      85% /etc/hosts
        /dev/sdb1      xfs       3906250000 100000000 3806250000      3% /srv/my data
        """;

    [Fact]
    public void A_real_answer_gives_the_processor_now_the_memory_and_every_real_disk_once()
    {
        var load = LinuxLoad.Parse(Good);
        Assert.Equal((true, 50, 8, false), (load.Available, load.Cpu, load.Cores, load.CpuMean));          // 50 of 100 ticks were neither idle nor waiting
        Assert.Equal(new LoadSize("", 11534336L * 1024, 22020096L * 1024, 52), load.Ram);
        Assert.Equal(["/", "/srv/my data"], load.Disks!.Select(d => d.Name));
        Assert.Equal(new LoadSize("/", 123731968L * 1024, 154140672L * 1024, 84), load.Disks![0]);
    }

    [Theory]
    [InlineData(null)] [InlineData("")] [InlineData("sh: not found")] [InlineData("#stat\ncpu x y\n#mem\nMemTotal: -5 kB\n#df\n/dev/sda1 ext4 a b c 1% /")]
    [InlineData("This service allows sftp connections only.")]
    public void Anything_else_is_nothing(string? text) => Assert.Same(MachineLoad.None, LinuxLoad.Parse(text));

    [Fact]
    public void A_part_that_is_missing_is_left_out()
    {
        var load = LinuxLoad.Parse("#stat\ncpu 1 1 1 1\n#cores\n#mem\nMemTotal: 1000 kB\nMemFree: 250 kB\n#df\n");
        Assert.Equal((null, null, 75), (load.Cpu, load.Cores, load.Ram!.Percent));
        Assert.Empty(load.Disks!);
        Assert.Null(LinuxLoad.Parse("#stat\ncpu 5 0 0 5 0\ncpu 5 0 0 5 0\n#mem\nMemTotal: 10 kB\nMemFree: 5 kB").Cpu);          // the two looks are the same moment
    }

    [Fact]
    public async Task The_command_reads_this_machine_and_writes_nothing()
    {
        Assert.SkipUnless(OperatingSystem.IsLinux(), "a Linux machine is needed");
        using var p = System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo("/bin/sh", ["-c", LinuxLoad.Command]) { RedirectStandardOutput = true, RedirectStandardError = true })!;
        var output = await p.StandardOutput.ReadToEndAsync(TestContext.Current.CancellationToken);
        Assert.Equal("", await p.StandardError.ReadToEndAsync(TestContext.Current.CancellationToken));
        var load = LinuxLoad.Parse(output);
        Assert.True(load.Available);
        Assert.InRange(load.Ram!.Percent, 1, 100);
        Assert.InRange(load.Cores!.Value, 1, 10_000);
        Assert.DoesNotContain('>', LinuxLoad.Command.Replace("2>/dev/null", "", StringComparison.Ordinal));
    }
}

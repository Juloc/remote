namespace Remote.Tests.Engine.StreamTests;

/// <summary>The scaling between the client of a remote desktop and the stream (docs/DECISIONS.md, 34), with a desktop that is only an array.</summary>
public sealed class ScaledSourceTests
{
    private sealed class FakeSource : IScreenSource
    {
        public List<(int X, int Y)> Moves { get; } = [];

        public int Width { get; private set; }

        public int Height { get; private set; }

        public byte[] Framebuffer { get; private set; } = [];

        public object FrameLock { get; } = new();

        public string? EndReason => null;

        public void SetSize(int width, int height)
        {
            lock (FrameLock)
            {
                (Width, Height) = (width, height);
                Framebuffer = new byte[width * height * 4];
            }
        }

        public Task ConnectAsync(CancellationToken cancellationToken) => Task.CompletedTask;

        public Task RunAsync(CancellationToken cancellationToken) => Task.CompletedTask;

        public void Disconnect()
        {
        }

        public void MouseMove(int x, int y) => Moves.Add((x, y));

        public void MouseButton(int button, bool down)
        {
        }

        public void MouseWheel(int delta, bool horizontal)
        {
        }

        public void Key(int scancode, bool extended, bool down)
        {
        }

        public void Unicode(char unit)
        {
        }

        public ValueTask DisposeAsync() => ValueTask.CompletedTask;
    }

    private sealed class Handler : IScreenHandler
    {
        public List<(int X, int Y, int Width, int Height)> Areas { get; } = [];

        public List<(int Width, int Height)> Sizes { get; } = [];

        public List<(int HotX, int HotY, int Width, int Height)> Cursors { get; } = [];

        public void Updated(int x, int y, int width, int height) => Areas.Add((x, y, width, height));

        public void Resized(int width, int height) => Sizes.Add((width, height));

        public void Cursor(int hotX, int hotY, int width, int height, ReadOnlySpan<byte> rgba)
        {
            Assert.Equal(width * height * 4, rgba.Length);
            Cursors.Add((hotX, hotY, width, height));
        }

        public void CursorHidden()
        {
        }

        public void CursorDefault()
        {
        }
    }

    private sealed class Rig
    {
        public (int Width, int Height)? Target = (0, 0);
        public bool Bypass;
        public readonly FakeSource Source = new();
        public readonly Handler Handler = new();
        public readonly ScaledSource Scaled;

        public Rig(int width, int height)
        {
            Scaled = new ScaledSource(Handler, (_, _) => Target, () => Bypass);
            Source.SetSize(width, height);
            Scaled.Attach(Source);
        }

        public IScreenHandler Reports => Scaled;
    }

    [Theory]
    [InlineData(1920, 1080, 0, 0, 0, 1920, 1080)]          // the browser has not said
    [InlineData(1920, 1080, 1920, 1080, 0, 1920, 1080)]
    [InlineData(1920, 1080, 1600, 900, 0, 1920, 1080)]     // not yet 1.25 times
    [InlineData(1920, 1080, 1536, 864, 0, 1536, 864)]      // exactly 1.25 times
    [InlineData(1920, 1080, 4000, 3000, 0, 1920, 1080)]    // never larger
    [InlineData(1365, 767, 4000, 3000, 0, 1365, 767)]      // an odd desktop that is not scaled stays as it is
    [InlineData(3440, 1440, 1400, 900, 0, 1400, 586)]      // fitted in its shape
    [InlineData(1920, 1080, 936, 2024, 0, 936, 526)]       // a phone held upright
    [InlineData(1920, 1080, 4000, 200, 0, 356, 200)]
    [InlineData(3440, 1440, 1450, 900, 1400, 1400, 586)]   // under a tenth more: what is shown stays
    [InlineData(3440, 1440, 1800, 900, 1400, 1800, 752)]   // zoomed in: more of it
    [InlineData(1920, 1080, 1632, 918, 960, 1632, 918)]    // scaled already: ends only well above where it begins
    [InlineData(1920, 1080, 1728, 972, 960, 1920, 1080)]
    [InlineData(1920, 1080, 1632, 918, 0, 1920, 1080)]
    public void The_size_of_the_picture(int width, int height, int targetWidth, int targetHeight, int currentWidth, int expectedWidth, int expectedHeight)
    {
        var current = currentWidth == 0 ? (0, 0) : (currentWidth, (int)Math.Round((double)currentWidth * height / width) & ~1);

        Assert.Equal((expectedWidth, expectedHeight), ScaledSource.Decide(width, height, targetWidth, targetHeight, current));
    }

    [Theory]
    [InlineData(5120, 2160, 0, 0)]
    [InlineData(5120, 2160, 5120, 2160)]
    [InlineData(7680, 4320, 0, 0)]
    [InlineData(16384, 2000, 0, 0)]
    public void A_desktop_the_encoder_does_not_take_is_always_made_smaller(int width, int height, int targetWidth, int targetHeight)
    {
        var (w, h) = ScaledSource.Decide(width, height, targetWidth, targetHeight, (0, 0));

        Assert.True(H264Encoder.Supports(w, h), $"{w} x {h}");
        Assert.True(w < width && h < height);
        Assert.InRange((double)w / h, (double)width / height * 0.98, (double)width / height * 1.02);
        Assert.True(w > width / 3, "not smaller than it has to be");
    }

    [Fact]
    public void Without_scaling_everything_passes_and_the_framebuffer_is_the_clients_own()
    {
        var rig = new Rig(800, 600);

        Assert.False(rig.Scaled.Refresh());
        rig.Reports.Updated(3, 4, 5, 6);
        rig.Scaled.MouseMove(799, 599);

        Assert.Same(rig.Source.Framebuffer, rig.Scaled.Framebuffer);
        Assert.Same(rig.Source.FrameLock, rig.Scaled.FrameLock);
        Assert.Equal((800, 600), (rig.Scaled.Width, rig.Scaled.Height));
        Assert.Equal([(3, 4, 5, 6)], rig.Handler.Areas);
        Assert.Equal([(799, 599)], rig.Source.Moves);
    }

    [Fact]
    public void A_change_becomes_the_rectangle_of_the_small_picture_that_covers_it()
    {
        var rig = new Rig(1000, 600);
        rig.Target = (500, 300);
        Assert.True(rig.Scaled.Refresh());
        Assert.False(rig.Scaled.Refresh());
        Assert.Equal((500, 300), (rig.Scaled.Width, rig.Scaled.Height));
        Assert.Equal(500 * 300 * 4, rig.Scaled.Framebuffer.Length);
        Assert.Same(rig.Source.FrameLock, rig.Scaled.FrameLock);

        // one white pixel at an odd place: the block it lies in gets a quarter of it
        rig.Source.Framebuffer.AsSpan((301 * 1000 + 701) * 4, 4).Fill(255);
        rig.Reports.Updated(701, 301, 1, 1);

        Assert.Equal((350, 150, 1, 1), Assert.Single(rig.Handler.Areas));
        Assert.Equal(64, rig.Scaled.Framebuffer[(150 * 500 + 350) * 4]);
    }

    [Theory]
    [InlineData(0, 0, 0, 0)]
    [InlineData(499, 299, 999, 599)]
    [InlineData(60000, 60000, 999, 599)]
    [InlineData(-5, -5, 0, 0)]
    public void The_pointer_goes_back_to_the_real_desktop_edge_to_edge(int x, int y, int realX, int realY)
    {
        var rig = new Rig(1000, 600);
        rig.Target = (500, 300);
        rig.Scaled.Refresh();

        rig.Scaled.MouseMove(x, y);

        Assert.Equal((realX, realY), Assert.Single(rig.Source.Moves));
    }

    [Fact]
    public void A_new_size_of_the_desktop_makes_a_new_picture_and_a_change_reported_before_that_is_left_out()
    {
        var rig = new Rig(1000, 600);
        rig.Target = (500, 300);
        rig.Scaled.Refresh();

        rig.Source.SetSize(400, 300);
        rig.Reports.Updated(0, 0, 400, 300);      // the small picture still is that of the old size
        Assert.Empty(rig.Handler.Areas);
        Assert.Equal((500, 300), (rig.Scaled.Width, rig.Scaled.Height));
        rig.Reports.Resized(400, 300);

        Assert.Equal((400, 300), Assert.Single(rig.Handler.Sizes));
        Assert.Same(rig.Source.Framebuffer, rig.Scaled.Framebuffer);
    }

    [Fact]
    public void While_the_desktop_may_still_follow_nothing_changes()
    {
        var rig = new Rig(1000, 600);
        rig.Target = null;
        Assert.False(rig.Scaled.Refresh());
        Assert.Equal(1000, rig.Scaled.Width);

        rig.Target = (500, 300);
        rig.Scaled.Refresh();
        rig.Target = null;
        Assert.False(rig.Scaled.Refresh());
        Assert.Equal(500, rig.Scaled.Width);
    }

    [Fact]
    public void With_the_servers_own_pictures_nothing_is_scaled()
    {
        var rig = new Rig(1000, 600);
        rig.Target = (500, 300);
        rig.Scaled.Refresh();

        rig.Bypass = true;
        rig.Scaled.MouseMove(700, 400);

        Assert.False(rig.Scaled.Refresh());
        Assert.Equal((1000, 600), (rig.Scaled.Width, rig.Scaled.Height));
        Assert.Equal((700, 400), Assert.Single(rig.Source.Moves));
    }

    [Fact]
    public void The_pointer_shape_shrinks_with_the_picture_and_is_sent_again_when_the_measure_changes()
    {
        var rig = new Rig(2000, 1200);
        rig.Reports.Cursor(16, 8, 64, 64, new byte[64 * 64 * 4]);

        rig.Target = (1000, 600);
        rig.Scaled.Refresh();
        rig.Target = (400, 240);
        rig.Scaled.Refresh();

        // never under 16 pixels
        Assert.Equal([(16, 8, 64, 64), (8, 4, 32, 32), (4, 2, 16, 16)], rig.Handler.Cursors);
    }
}

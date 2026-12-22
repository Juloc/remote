using Remote.Integrations.Display.Video;

namespace Remote.Integrations.Display;

/// <summary>
/// Sits between the client of a remote desktop (RDP, VNC) and <see cref="ScreenStream"/> and shows the desktop made smaller when it is much larger
/// than what the browser sees of it and does not change its own size (a Mac, many VNC servers, a fixed resolution), or larger than the encoder
/// takes (docs/DECISIONS.md, 34). It is both the source the stream reads and the handler the client reports to: changed rectangles become rectangles
/// of the small picture, the pointer of the browser is mapped back to the real desktop, the cursor shape shrinks with the picture, everything else
/// passes through. While nothing is scaled, the framebuffer is the client's own (no copy).
///
/// <see cref="FrameLock"/> is the client's own lock in every state: it guards the real picture and the small one.
/// </summary>
public sealed class ScaledSource : IScreenSource, Rdp.IRdpHandler
{
    /// <summary>A picture is only made smaller from this factor down (the desktop is at least 1.25 times what is shown).</summary>
    internal const double ScaleFrom = 0.8;

    // A change of the factor under this share is not worth a new picture, and scaling ends only this far above where it begins.
    private const double Hysteresis = 0.1;

    // A cursor is not made smaller than this on its longer side: it would be lost on the picture.
    private const int SmallestCursor = 16;

    private readonly IScreenHandler _outer;
    private readonly Func<int, int, (int Width, int Height)?> _target;
    private readonly Func<bool> _bypass;
    private IScreenSource _inner = null!;
    private Downscaler? _scaler;       // null: the real picture is shown; written under FrameLock
    private readonly Lock _cursorGate = new();
    private (int HotX, int HotY, int Width, int Height, byte[] Rgba)? _cursor;

    /// <param name="target">For the real size of the desktop: how many pixels the browser wants of the whole picture ((0, 0): it has not said), or null while the desktop may still follow the window and nothing should change.</param>
    /// <param name="bypass">True while the server's own pictures go to the browser (RDPGFX): then nothing is scaled or mapped.</param>
    public ScaledSource(IScreenHandler outer, Func<int, int, (int Width, int Height)?> target, Func<bool>? bypass = null)
    {
        _outer = outer;
        _target = target;
        _bypass = bypass ?? (static () => false);
    }

    /// <summary>The client this stands in front of; to be called once, before anything else (the client needs this object as its handler when it is made).</summary>
    public void Attach(IScreenSource inner) => _inner = inner;

    private Downscaler? Active => _bypass() ? null : Volatile.Read(ref _scaler);

    public int Width => Active?.Width ?? _inner.Width;

    public int Height => Active?.Height ?? _inner.Height;

    public byte[] Framebuffer => Active?.Pixels ?? _inner.Framebuffer;

    public (byte[] Pixels, int Width, int Height) Picture => Active is { } scaler ? (scaler.Pixels, scaler.Width, scaler.Height) : _inner.Picture;

    public object FrameLock => _inner.FrameLock;

    public string? EndReason => _inner.EndReason;

    /// <summary>
    /// The size of the picture for a desktop of this size: the desktop's own, or a smaller one with the same shape that fits into the target.
    /// current is what is shown now of a desktop of this size ((0, 0) or the size itself: nothing is scaled). Never larger than the desktop,
    /// even sides when scaled, and always something the encoder takes.
    /// </summary>
    internal static (int Width, int Height) Decide(int sourceWidth, int sourceHeight, int targetWidth, int targetHeight, (int Width, int Height) current)
    {
        var source = (sourceWidth, sourceHeight);
        if (sourceWidth < H264Encoder.MinSize || sourceHeight < H264Encoder.MinSize)
        {
            return source;
        }

        var encodable = H264Encoder.Supports(sourceWidth & ~1, sourceHeight & ~1);
        var factor = targetWidth > 0 && targetHeight > 0 ? Math.Min(1.0, Math.Min((double)targetWidth / sourceWidth, (double)targetHeight / sourceHeight)) : 1.0;
        var scaled = current.Width > 0 && current.Width < sourceWidth;
        if (encodable && factor > (scaled ? ScaleFrom * (1 + Hysteresis) : ScaleFrom))
        {
            return source;
        }

        if (!encodable)
        {
            var most = Math.Min(1.0, Math.Min((double)H264Encoder.MaxSize / Math.Max(sourceWidth, sourceHeight),
                Math.Sqrt(H264Encoder.MaxMacroblocks * 256.0 / ((long)sourceWidth * sourceHeight))));
            factor = Math.Min(factor, most);
        }

        if (scaled && H264Encoder.Supports(current.Width, current.Height) && Math.Abs(factor * sourceWidth / current.Width - 1) <= Hysteresis)
        {
            return current;
        }

        while (true)
        {
            var width = Side(sourceWidth, factor);
            var height = Side(sourceHeight, factor);
            if (H264Encoder.Supports(width, height))
            {
                return (width, height);
            }

            factor *= 0.995;       // rounded up to whole macroblocks it was still too large
        }
    }

    // Even, at least what the encoder takes, and enough for the scaler (a block holds at most 256 rows).
    private static int Side(int source, double factor) =>
        Math.Max(Math.Max(H264Encoder.MinSize, (source + 255) / 256 + 1), (int)Math.Round(source * factor)) & ~1;

    /// <summary>Looks again at what is wanted and at the desktop's size; true when the picture has another size now (the whole of it is made then).</summary>
    public bool Refresh()
    {
        if (_bypass())
        {
            return false;
        }

        var target = _target(_inner.Width, _inner.Height);
        lock (FrameLock)
        {
            var (sourceWidth, sourceHeight) = (_inner.Width, _inner.Height);
            var scaler = _scaler;
            var same = scaler is null || (scaler.SourceWidth == sourceWidth && scaler.SourceHeight == sourceHeight);
            var shown = scaler is null || !same ? (sourceWidth, sourceHeight) : (scaler.Width, scaler.Height);
            if (target is null && same)
            {
                // The desktop may still follow the window: what is shown stays (but never something the encoder does not take).
                if (H264Encoder.Supports(shown.Item1 & ~1, shown.Item2 & ~1))
                {
                    return false;
                }
            }

            var (targetWidth, targetHeight) = target ?? (0, 0);
            var (width, height) = Decide(sourceWidth, sourceHeight, targetWidth, targetHeight, shown);
            if (width == sourceWidth && height == sourceHeight)
            {
                if (scaler is null)
                {
                    return false;
                }

                Volatile.Write(ref _scaler, null);
            }
            else
            {
                if (same && scaler is not null && scaler.Width == width && scaler.Height == height)
                {
                    return false;
                }

                var next = new Downscaler(sourceWidth, sourceHeight, width, height);
                next.Render(_inner.Framebuffer, sourceWidth * 4, 0, 0, sourceWidth, sourceHeight);
                Volatile.Write(ref _scaler, next);
            }
        }

        PublishCursor();
        return true;
    }

    // ---- what the client reports ----

    void IScreenHandler.Updated(int x, int y, int width, int height)
    {
        var area = (X: x, Y: y, Width: width, Height: height);
        if (!_bypass())
        {
            lock (FrameLock)
            {
                var scaler = _scaler;
                if (scaler is not null)
                {
                    if (scaler.SourceWidth != _inner.Width || scaler.SourceHeight != _inner.Height)
                    {
                        return;       // another size is on its way (Resized): the whole picture is made then
                    }

                    area = scaler.Render(_inner.Framebuffer, _inner.Width * 4, x, y, width, height);
                }
            }
        }

        if (area.Width > 0 && area.Height > 0)
        {
            _outer.Updated(area.X, area.Y, area.Width, area.Height);
        }
    }

    void IScreenHandler.Resized(int width, int height)
    {
        Refresh();
        _outer.Resized(Width, Height);
    }

    void IScreenHandler.Cursor(int hotX, int hotY, int width, int height, ReadOnlySpan<byte> rgba)
    {
        lock (_cursorGate)
        {
            _cursor = (hotX, hotY, width, height, rgba.ToArray());
        }

        PublishCursor();
    }

    void IScreenHandler.CursorHidden()
    {
        lock (_cursorGate)
        {
            _cursor = null;
        }

        _outer.CursorHidden();
    }

    void IScreenHandler.CursorDefault()
    {
        lock (_cursorGate)
        {
            _cursor = null;
        }

        _outer.CursorDefault();
    }

    // The shape in the measure of the picture that is shown: sent when it comes and again when the measure changes.
    private void PublishCursor()
    {
        lock (_cursorGate)
        {
            if (_cursor is not var (hotX, hotY, width, height, rgba))
            {
                return;
            }

            var scaler = Active;
            var factor = scaler is null ? 1.0 : (double)scaler.Width / scaler.SourceWidth;
            var longer = Math.Max(width, height);
            factor = Math.Max(factor, Math.Min(1.0, (double)SmallestCursor / Math.Max(1, longer)));
            var w = Math.Max(1, (int)Math.Round(width * factor));
            var h = Math.Max(1, (int)Math.Round(height * factor));
            if ((w == width && h == height) || width < 1 || height < 1 || rgba.Length < (long)width * height * 4)
            {
                _outer.Cursor(hotX, hotY, width, height, rgba);
                return;
            }

            _outer.Cursor(Math.Min(w - 1, hotX * w / width), Math.Min(h - 1, hotY * h / height), w, h, Shrink(rgba, width, height, w, h));
        }
    }

    // RGBA with straight alpha: the colours are weighted by it, or the transparent surroundings would darken the edges.
    private static byte[] Shrink(byte[] rgba, int width, int height, int w, int h)
    {
        var result = new byte[w * h * 4];
        for (var y = 0; y < h; y++)
        {
            for (var x = 0; x < w; x++)
            {
                long red = 0, green = 0, blue = 0, alpha = 0;
                var (left, right) = (x * width / w, (x + 1) * width / w);
                var (top, bottom) = (y * height / h, (y + 1) * height / h);
                for (var row = top; row < bottom; row++)
                {
                    for (var column = left; column < right; column++)
                    {
                        var at = (row * width + column) * 4;
                        var a = rgba[at + 3];
                        red += rgba[at] * a;
                        green += rgba[at + 1] * a;
                        blue += rgba[at + 2] * a;
                        alpha += a;
                    }
                }

                if (alpha > 0)
                {
                    var target = (y * w + x) * 4;
                    result[target] = (byte)(red / alpha);
                    result[target + 1] = (byte)(green / alpha);
                    result[target + 2] = (byte)(blue / alpha);
                    result[target + 3] = (byte)(alpha / ((right - left) * (bottom - top)));
                }
            }
        }

        return result;
    }

    // ---- passed on ----

    public Task ConnectAsync(CancellationToken cancellationToken) => _inner.ConnectAsync(cancellationToken);

    public Task RunAsync(CancellationToken cancellationToken) => _inner.RunAsync(cancellationToken);

    public void Disconnect() => _inner.Disconnect();

    public void MouseMove(int x, int y)
    {
        var scaler = Active;
        if (scaler is null)
        {
            _inner.MouseMove(x, y);
            return;
        }

        _inner.MouseMove(Back(x, scaler.Width, scaler.SourceWidth), Back(y, scaler.Height, scaler.SourceHeight));
    }

    // The edges of the small picture are the edges of the desktop (hot corners, a panel that shows itself).
    private static int Back(int at, int shown, int real) => (int)(((long)Math.Clamp(at, 0, shown - 1) * (real - 1) + (shown - 1) / 2) / (shown - 1));

    public void MouseButton(int button, bool down) => _inner.MouseButton(button, down);

    public void MouseWheel(int delta, bool horizontal) => _inner.MouseWheel(delta, horizontal);

    public void Key(int scancode, bool extended, bool down) => _inner.Key(scancode, extended, down);

    public void Unicode(char unit) => _inner.Unicode(unit);

    public ValueTask DisposeAsync() => _inner.DisposeAsync();
}

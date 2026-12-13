namespace Remote.Integrations.Display.Vnc;

// The client's own copy of the picture while a rectangle is decoded (no lock needed: only the read loop touches it). Finished rectangles are
// copied to the framebuffer the session encodes from. BGRX, four bytes a pixel, top row first.
// `reuse` is an array of an earlier canvas: it is kept when it holds enough pixels (then cleared to black over the used part), so a server that
// changes the desktop size again and again costs no new allocation (the array never shrinks; it is longer than the picture then, and the stride is the width).
internal sealed class RfbCanvas(int width, int height, byte[]? reuse = null)
{
    public int Width { get; } = width;

    public int Height { get; } = height;

    public byte[] Pixels { get; } = Buffer(reuse, checked(width * height * 4));

    // The array to use for `needed` bytes: `reuse` when it is big enough (the first `needed` bytes cleared), else a new one.
    internal static byte[] Buffer(byte[]? reuse, int needed)
    {
        if (reuse is null || reuse.Length < needed)
        {
            return new byte[needed];
        }

        Array.Clear(reuse, 0, needed);
        return reuse;
    }

    public int Stride => Width * 4;

    // Throws when a rectangle sticks out of the picture: a server that does that is broken, and writing there would corrupt memory.
    public void Check(int x, int y, int w, int h)
    {
        if (x < 0 || y < 0 || w < 0 || h < 0 || x + w > Width || y + h > Height)
        {
            throw new VncProtocolException($"a rectangle {w} x {h} at {x},{y} outside the {Width} x {Height} screen");
        }
    }

    public void Fill(int x, int y, int w, int h, byte b, byte g, byte r)
    {
        for (var row = 0; row < h; row++)
        {
            var at = (y + row) * Stride + x * 4;
            for (var column = 0; column < w; column++, at += 4)
            {
                Pixels[at] = b;
                Pixels[at + 1] = g;
                Pixels[at + 2] = r;
                Pixels[at + 3] = 0xFF;
            }
        }
    }
}

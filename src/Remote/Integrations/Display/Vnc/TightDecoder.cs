// MIT, Copyright (c) 2026 Matthix, see NOTICE.md
namespace Remote.Integrations.Display.Vnc;

// Encoding 7, Tight, without JPEG: a rectangle is one colour, or its pixels (as they are, as indexes into a palette, or as the difference to
// what their neighbours predict), packed with one of four zlib streams that last for the whole connection. A server sends JPEG only to a client
// that announces a quality level, which this one does not (there is no JPEG decoder without a new package).
// A "TPIXEL" is three bytes, red first: with 24 colour bits in a 32-bit pixel the unused byte is left out.
internal sealed class TightDecoder : IDisposable
{
    // Data shorter than this comes as it is, without a length and without zlib.
    private const int MinToCompress = 12;

    private const int Fill = 8, Jpeg = 9;
    private const int FilterCopy = 0, FilterPalette = 1, FilterGradient = 2;

    private readonly VncDecoders.Inflation?[] _streams = new VncDecoders.Inflation?[4];
    private readonly byte[] _palette = new byte[256 * 3];     // red first, as it came
    private byte[] _row = [];

    public void Decode(RfbReader reader, RfbCanvas canvas, int x, int y, int w, int h)
    {
        canvas.Check(x, y, w, h);
        var control = reader.U8();
        // The low four bits start streams anew, whatever follows
        for (var i = 0; i < _streams.Length; i++)
        {
            if ((control & (1 << i)) != 0)
            {
                _streams[i]?.Dispose();
                _streams[i] = null;
            }
        }

        var method = control >> 4;
        if (method == Fill)
        {
            Span<byte> colour = stackalloc byte[3];
            reader.ReadExactly(colour);
            canvas.Fill(x, y, w, h, colour[2], colour[1], colour[0]);
            return;
        }

        if (method == Jpeg)
        {
            throw new VncProtocolException("a JPEG picture that was not asked for");
        }

        if (method > 7)
        {
            throw new VncProtocolException("a Tight rectangle of unknown kind " + control);
        }

        // Basic compression: bits 4 and 5 name the stream, bit 6 says that a filter is named
        var filter = (method & 4) != 0 ? reader.U8() : FilterCopy;
        var colours = 0;
        int rowSize;
        switch (filter)
        {
            case FilterCopy:
            case FilterGradient:
                rowSize = w * 3;
                break;
            case FilterPalette:
                colours = reader.U8() + 1;
                reader.ReadExactly(_palette.AsSpan(0, colours * 3));
                // Two colours take a bit a pixel (every row starting on a byte), more take a byte
                rowSize = colours <= 2 ? (w + 7) / 8 : w;
                break;
            default:
                throw new VncProtocolException("a Tight filter of unknown kind " + filter);
        }

        // The rectangle is inside the screen, so this is bounded by the screen's size
        var size = (long)rowSize * h;
        VncDecoders.Pieces? data = null;
        if (size >= MinToCompress)
        {
            var length = CompactLength(reader);
            // zlib makes data it cannot pack only a little longer
            if (length > size + size / 8 + 1024)
            {
                throw new VncProtocolException($"{length} compressed bytes for {size} bytes of picture");
            }

            var stream = _streams[method & 3] ??= new VncDecoders.Inflation();
            data = new VncDecoders.Pieces(stream.Next(reader.Bytes(length)));
        }

        if (_row.Length < rowSize)
        {
            _row = new byte[rowSize];
        }

        var row = _row.AsSpan(0, rowSize);
        for (var line = 0; line < h; line++)
        {
            if (data is null)
            {
                reader.ReadExactly(row);
            }
            else
            {
                data.ReadExactly(row);
            }

            var at = (y + line) * canvas.Stride + x * 4;
            switch (filter)
            {
                case FilterCopy:
                    Copy(row, canvas.Pixels.AsSpan(at, w * 4));
                    break;
                case FilterPalette:
                    Indexed(row, canvas.Pixels.AsSpan(at, w * 4), colours);
                    break;
                default:
                    Gradient(row, canvas.Pixels, at, line == 0 ? 0 : canvas.Stride, w);
                    break;
            }
        }

        data?.End();
    }

    private static void Copy(ReadOnlySpan<byte> row, Span<byte> destination)
    {
        for (int from = 0, to = 0; to < destination.Length; from += 3, to += 4)
        {
            destination[to] = row[from + 2];
            destination[to + 1] = row[from + 1];
            destination[to + 2] = row[from];
            destination[to + 3] = 0xFF;
        }
    }

    private void Indexed(ReadOnlySpan<byte> row, Span<byte> destination, int colours)
    {
        var width = destination.Length / 4;
        for (var column = 0; column < width; column++)
        {
            // With a bit a pixel the leftmost one is the highest bit
            var index = colours <= 2 ? (row[column >> 3] >> (7 - (column & 7))) & 1 : row[column];
            if (index >= colours)
            {
                throw new VncProtocolException("a Tight palette index out of range");
            }

            var to = column * 4;
            destination[to] = _palette[index * 3 + 2];
            destination[to + 1] = _palette[index * 3 + 1];
            destination[to + 2] = _palette[index * 3];
            destination[to + 3] = 0xFF;
        }
    }

    // The server sent, for every colour of every pixel, how far it is from what its neighbours predict: left + above - above-left, kept within
    // 0 and 255. Outside the rectangle there is nothing (zero). `up` is the way back to the row above, 0 in the first row; that row is already
    // decoded on the canvas.
    private static void Gradient(ReadOnlySpan<byte> row, byte[] pixels, int at, int up, int width)
    {
        for (var column = 0; column < width; column++, at += 4)
        {
            for (var channel = 0; channel < 3; channel++)
            {
                var left = column > 0 ? pixels[at + channel - 4] : 0;
                var above = up > 0 ? pixels[at + channel - up] : 0;
                var aboveLeft = column > 0 && up > 0 ? pixels[at + channel - up - 4] : 0;
                // The canvas is blue first, the data red first
                pixels[at + channel] = (byte)(row[column * 3 + 2 - channel] + Math.Clamp(left + above - aboveLeft, 0, 255));
            }

            pixels[at + 3] = 0xFF;
        }
    }

    // A length in one to three bytes: seven bits each, the lowest first, the top bit saying that more follow; the third byte counts in full.
    private static int CompactLength(RfbReader reader)
    {
        int part = reader.U8();
        var length = part & 0x7F;
        if ((part & 0x80) != 0)
        {
            part = reader.U8();
            length |= (part & 0x7F) << 7;
            if ((part & 0x80) != 0)
            {
                length |= reader.U8() << 14;
            }
        }

        return length;
    }

    public void Dispose()
    {
        foreach (var stream in _streams)
        {
            stream?.Dispose();
        }
    }
}

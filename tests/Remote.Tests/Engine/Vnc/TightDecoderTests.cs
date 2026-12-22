using System.IO.Compression;
using Remote.Integrations.Display.Vnc;
using Compressor = Remote.Tests.Engine.VncTests.VncDecoderTests.Compressor;

namespace Remote.Tests.Engine.VncTests;

/// <summary>
/// Tight with rectangles built by hand. The control byte: the low four bits reset zlib streams, the high four say what follows.
/// Pixels are sent red first and stand blue first on the canvas.
/// </summary>
public sealed class TightDecoderTests
{
    private const byte Fill = 0x80, Filtered = 0x40, Palette = 1, Gradient = 2;

    private static RfbReader Reader(params byte[][] parts) => new(new MemoryStream(parts.SelectMany(p => p).ToArray()));

    // Red, green and blue of a pixel, read back from the canvas
    private static byte[] At(RfbCanvas canvas, int x, int y)
    {
        var at = y * canvas.Stride + x * 4;
        return [canvas.Pixels[at + 2], canvas.Pixels[at + 1], canvas.Pixels[at]];
    }

    private static byte[] Noise(int bytes, int seed)
    {
        var data = new byte[bytes];
        new Random(seed).NextBytes(data);
        return data;
    }

    private static byte[] Length(int n) =>
        n < 0x80 ? [(byte)n] : n < 0x4000 ? [(byte)(n | 0x80), (byte)(n >> 7)] : [(byte)(n | 0x80), (byte)((n >> 7) | 0x80), (byte)(n >> 14)];

    private static byte[] Packed(Compressor compressor, byte[] plain)
    {
        var data = compressor.Piece(plain);
        return [.. Length(data.Length), .. data];
    }

    private static void AssertPixels(RfbCanvas canvas, byte[] rgb, int x, int y, int w, int h)
    {
        for (var row = 0; row < h; row++)
        {
            for (var column = 0; column < w; column++)
            {
                var at = (row * w + column) * 3;
                Assert.Equal(rgb[at..(at + 3)], At(canvas, x + column, y + row));
                Assert.Equal(0xFF, canvas.Pixels[(y + row) * canvas.Stride + (x + column) * 4 + 3]);
            }
        }
    }

    private static void Refused(string part, int w, int h, params byte[][] data)
    {
        using var decoder = new TightDecoder();
        var error = Assert.Throws<VncProtocolException>(() => decoder.Decode(Reader(data), new RfbCanvas(64, 64), 0, 0, w, h));
        Assert.Contains(part, error.Message);
    }

    [Fact]
    public void A_fill_is_one_colour_inside_its_rectangle()
    {
        var canvas = new RfbCanvas(8, 8);
        using var decoder = new TightDecoder();
        decoder.Decode(Reader([Fill, 1, 2, 3]), canvas, 2, 3, 4, 2);
        Assert.Equal([1, 2, 3], At(canvas, 2, 3));
        Assert.Equal([1, 2, 3], At(canvas, 5, 4));
        Assert.Equal([0, 0, 0], At(canvas, 6, 4));
        Assert.Equal([0, 0, 0], At(canvas, 2, 5));
    }

    [Theory]
    [InlineData(3, 1)]
    [InlineData(1, 3)]
    [InlineData(1, 1)]
    public void Fewer_than_twelve_bytes_come_without_length_and_zlib(int w, int h)
    {
        var rgb = Noise(w * h * 3, 1);
        var canvas = new RfbCanvas(8, 8);
        using var decoder = new TightDecoder();
        var reader = Reader([0x00], rgb, [0x77]);
        decoder.Decode(reader, canvas, 1, 1, w, h);
        AssertPixels(canvas, rgb, 1, 1, w, h);
        Assert.Equal(0x77, reader.U8());
    }

    [Theory]
    [InlineData(0x00)]                    // basic, the copy filter implied
    [InlineData(Filtered)]                // the copy filter named
    public void Twelve_bytes_and_more_are_compressed(byte control)
    {
        var rgb = Noise(4 * 1 * 3, 2);
        using var compressor = new Compressor();
        var canvas = new RfbCanvas(8, 8);
        using var decoder = new TightDecoder();
        var reader = Reader([control], (control & Filtered) != 0 ? [0] : [], Packed(compressor, rgb), [0x77]);
        decoder.Decode(reader, canvas, 0, 0, 4, 1);
        AssertPixels(canvas, rgb, 0, 0, 4, 1);
        Assert.Equal(0x77, reader.U8());
    }

    [Theory]
    [InlineData(5, 4)]                    // the length in one byte
    [InlineData(30, 20)]                  // two
    [InlineData(100, 70)]                 // three
    public void The_length_takes_one_to_three_bytes(int w, int h)
    {
        var rgb = Noise(w * h * 3, 3);
        using var compressor = new Compressor(CompressionLevel.NoCompression);
        var canvas = new RfbCanvas(128, 128);
        using var decoder = new TightDecoder();
        decoder.Decode(Reader([0x00], Packed(compressor, rgb)), canvas, 0, 0, w, h);
        AssertPixels(canvas, rgb, 0, 0, w, h);
    }

    [Fact]
    public void A_palette_of_two_takes_a_bit_a_pixel_and_each_row_starts_on_a_byte()
    {
        // 10 pixels a row are two bytes; six rows are twelve bytes: compressed
        byte[] bits = [0b1011_0001, 0b1000_0000, 0b0000_0000, 0b0100_0000, 0, 0, 0, 0, 0, 0, 0, 0];
        using var compressor = new Compressor();
        var canvas = new RfbCanvas(10, 6);
        using var decoder = new TightDecoder();
        decoder.Decode(Reader([Filtered, Palette, 1, 9, 9, 9, 200, 0, 0], Packed(compressor, bits)), canvas, 0, 0, 10, 6);
        var set = new HashSet<(int, int)> { (0, 0), (2, 0), (3, 0), (7, 0), (8, 0), (9, 1) };
        for (var y = 0; y < 6; y++)
        {
            for (var x = 0; x < 10; x++)
            {
                Assert.Equal(set.Contains((x, y)) ? new byte[] { 200, 0, 0 } : [9, 9, 9], At(canvas, x, y));
            }
        }
    }

    [Fact]
    public void A_short_palette_rectangle_is_not_compressed()
    {
        var canvas = new RfbCanvas(16, 2);
        using var decoder = new TightDecoder();
        decoder.Decode(Reader([Filtered, Palette, 1, 0, 0, 255, 255, 255, 255, 0xF0, 0x0F, 0x00, 0x01]), canvas, 0, 0, 16, 2);
        Assert.Equal([255, 255, 255], At(canvas, 3, 0));
        Assert.Equal([0, 0, 255], At(canvas, 4, 0));
        Assert.Equal([255, 255, 255], At(canvas, 15, 0));
        Assert.Equal([255, 255, 255], At(canvas, 15, 1));
        Assert.Equal([0, 0, 255], At(canvas, 14, 1));
    }

    [Theory]
    [InlineData(5)]
    [InlineData(256)]
    public void A_larger_palette_takes_a_byte_a_pixel(int colours)
    {
        var palette = Noise(colours * 3, 4);
        var indexes = Enumerable.Range(0, 64 * 8).Select(i => (byte)(i * 7 % colours)).ToArray();
        using var compressor = new Compressor();
        var canvas = new RfbCanvas(64, 8);
        using var decoder = new TightDecoder();
        decoder.Decode(Reader([Filtered, Palette, (byte)(colours - 1)], palette, Packed(compressor, indexes)), canvas, 0, 0, 64, 8);
        AssertPixels(canvas, indexes.SelectMany(i => palette[(i * 3)..(i * 3 + 3)]).ToArray(), 0, 0, 64, 8);
    }

    [Fact]
    public void The_gradient_filter_against_an_example_worked_by_hand()
    {
        // 2 x 2 pixels, the channels red, green, blue. Predicted = left + above - above-left, kept within 0 and 255; sent is value - predicted.
        //   (0,0): nothing around, predicted 0:                        sent 100, 250, 5    -> 100, 250, 5
        //   (1,0): predicted = left 100, 250, 5:                       sent 10, 10, 251    -> 110, 4 (wraps), 0 (wraps)
        //   (0,1): predicted = above 100, 250, 5:                      sent 100, 0, 0      -> 200, 250, 5
        //   (1,1): 200+110-100=210; 250+4-250=4; 5+0-5=0:              sent 1, 2, 3        -> 211, 6, 3
        byte[] sent = [100, 250, 5, 10, 10, 251, 100, 0, 0, 1, 2, 3];
        using var compressor = new Compressor();
        var canvas = new RfbCanvas(4, 4);
        canvas.Fill(0, 0, 4, 4, 77, 77, 77);                            // what is outside the rectangle does not count
        using var decoder = new TightDecoder();
        decoder.Decode(Reader([Filtered, Gradient], Packed(compressor, sent)), canvas, 1, 1, 2, 2);
        AssertPixels(canvas, [100, 250, 5, 110, 4, 0, 200, 250, 5, 211, 6, 3], 1, 1, 2, 2);
    }

    [Fact]
    public void The_gradient_prediction_is_cut_off_at_the_ends_of_a_byte()
    {
        // Red: 0, 200 / 200, x: predicted 400, cut to 255. Green: 200, 0 / 0, x: predicted -200, cut to 0.
        byte[] rgb = [0, 200, 0, 200, 0, 0, 200, 0, 0, 255, 0, 0];
        byte[] sent = [0, 200, 0, 200, 56, 0, 200, 56, 0, 0, 0, 0];
        using var compressor = new Compressor();
        var canvas = new RfbCanvas(2, 2);
        using var decoder = new TightDecoder();
        decoder.Decode(Reader([Filtered, Gradient], Packed(compressor, sent)), canvas, 0, 0, 2, 2);
        AssertPixels(canvas, rgb, 0, 0, 2, 2);
    }

    [Fact]
    public void Each_of_the_four_streams_goes_on_by_itself()
    {
        var compressors = Enumerable.Range(0, 4).Select(_ => new Compressor()).ToArray();
        var canvas = new RfbCanvas(32, 12);
        using var decoder = new TightDecoder();
        for (var round = 0; round < 3; round++)
        {
            for (var id = 0; id < 4; id++)
            {
                var rgb = Noise(8 * 4 * 3, id);          // the same again every round: the piece refers back to the round before
                decoder.Decode(Reader([(byte)(id << 4)], Packed(compressors[id], rgb)), canvas, id * 8, round * 4, 8, 4);
                AssertPixels(canvas, rgb, id * 8, round * 4, 8, 4);
            }
        }

        foreach (var compressor in compressors)
        {
            compressor.Dispose();
        }
    }

    [Theory]
    [InlineData(0)]
    [InlineData(1)]
    [InlineData(2)]
    [InlineData(3)]
    public void A_reset_bit_starts_its_stream_anew_and_without_it_the_stream_cannot_be_read(int id)
    {
        var rgb = Noise(8 * 4 * 3, 5);
        using var old = new Compressor();
        using var fresh = new Compressor();
        using var third = new Compressor();
        var canvas = new RfbCanvas(8, 4);
        using var decoder = new TightDecoder();
        var control = (byte)(id << 4);
        void Decode(byte first, Compressor compressor) => decoder.Decode(Reader([first], Packed(compressor, rgb)), canvas, 0, 0, 8, 4);

        Decode(control, old);
        Decode((byte)(control | (1 << id)), fresh);
        Decode(control, fresh);
        // A reset also comes with a rectangle that does not use the stream
        decoder.Decode(Reader([(byte)(Fill | (1 << id)), 0, 0, 0]), canvas, 0, 0, 8, 4);
        Decode(control, third);
        AssertPixels(canvas, rgb, 0, 0, 8, 4);
        using var unannounced = new Compressor();
        Assert.Throws<VncProtocolException>(() => Decode(control, unannounced));
    }

    [Fact]
    public void All_four_streams_reset_at_once()
    {
        var rgb = Noise(8 * 4 * 3, 6);
        var canvas = new RfbCanvas(8, 4);
        using var decoder = new TightDecoder();
        for (var round = 0; round < 2; round++)
        {
            decoder.Decode(Reader([Fill | 0x0F, 0, 0, 0]), canvas, 0, 0, 8, 4);
            for (var id = 0; id < 4; id++)
            {
                using var compressor = new Compressor();
                decoder.Decode(Reader([(byte)(id << 4)], Packed(compressor, rgb)), canvas, 0, 0, 8, 4);
                AssertPixels(canvas, rgb, 0, 0, 8, 4);
            }
        }
    }

    [Fact]
    public void The_end_of_a_long_piece_is_taken_in_before_the_next_one()
    {
        // Data that cannot be packed, a little over 8 kB: at some of these widths the server's flush lies behind what the inflater read for the
        // picture itself, and must not be lost for the next rectangle.
        for (var w = 2710; w <= 2740; w++)
        {
            var rgb = Noise(w * 3, w);
            using var compressor = new Compressor();
            var canvas = new RfbCanvas(w, 1);
            using var decoder = new TightDecoder();
            for (var i = 0; i < 3; i++)
            {
                decoder.Decode(Reader([0x00], Packed(compressor, rgb)), canvas, 0, 0, w, 1);
                AssertPixels(canvas, rgb, 0, 0, w, 1);
            }
        }
    }

    [Fact]
    public void Less_data_than_the_rectangle_needs_is_refused()
    {
        using var compressor = new Compressor();
        Refused("ends early", 8, 8, [0x00], Packed(compressor, new byte[8 * 6 * 3]));
    }

    [Theory]
    [InlineData(8 * 8 * 3 + 1)]
    [InlineData(500_000)]                  // packs into a few bytes and would be a lot of picture
    public void More_data_than_the_rectangle_needs_is_refused(int bytes)
    {
        using var compressor = new Compressor();
        Refused("longer than its rectangle", 8, 8, [0x00], Packed(compressor, new byte[bytes]));
    }

    [Fact]
    public void A_compressed_length_far_beyond_the_rectangle_is_refused_before_it_is_read()
    {
        Refused("compressed bytes", 8, 8, [0x00], Length(100_000));
    }

    [Fact]
    public void Damaged_compressed_data_is_refused()
    {
        Refused("damaged", 8, 8, [0x00], Length(5), [1, 2, 3, 4, 5]);
    }

    [Fact]
    public void A_stream_that_stops_in_the_middle_of_a_rectangle_ends_the_reading()
    {
        using var decoder = new TightDecoder();
        Assert.Throws<EndOfStreamException>(() => decoder.Decode(Reader([0x00], Length(100), new byte[20]), new RfbCanvas(8, 8), 0, 0, 8, 8));
    }

    [Theory]
    [InlineData(1)]                        // one colour: a bit a pixel
    [InlineData(3)]                        // three: a byte
    public void An_index_beyond_the_palette_is_refused(int colours)
    {
        using var compressor = new Compressor();
        var data = new byte[colours <= 2 ? 16 * 6 / 8 : 16 * 6];
        data[9] = colours <= 2 ? (byte)0x10 : (byte)3;
        Refused("palette index", 16, 6, [Filtered, Palette, (byte)(colours - 1)], new byte[colours * 3], Packed(compressor, data));
    }

    [Fact]
    public void A_rectangle_outside_the_screen_is_refused()
    {
        using var decoder = new TightDecoder();
        var canvas = new RfbCanvas(8, 8);
        Assert.Throws<VncProtocolException>(() => decoder.Decode(Reader([Fill, 1, 2, 3]), canvas, 4, 4, 8, 8));
        Assert.Throws<VncProtocolException>(() => decoder.Decode(Reader([Fill, 1, 2, 3]), canvas, 0, 0, 65535, 65535));
    }

    [Theory]
    [InlineData(0x90, "JPEG")]
    [InlineData(0xA0, "unknown kind")]
    [InlineData(0xF0, "unknown kind")]
    public void Jpeg_and_other_kinds_that_were_not_asked_for_are_refused(byte control, string part)
    {
        Refused(part, 8, 8, [control], new byte[300]);
    }

    [Fact]
    public void A_filter_that_does_not_exist_is_refused()
    {
        Refused("filter", 8, 8, [Filtered, 3], new byte[300]);
    }
}

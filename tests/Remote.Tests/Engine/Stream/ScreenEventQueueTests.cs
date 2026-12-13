namespace Remote.Tests.Engine.StreamTests;

/// <summary>Die Warteschlange zum Browser bleibt klein, wenn der entfernte Rechner schneller schickt als der Browser liest (Befund 2 vom 13.12.).</summary>
public sealed class ScreenEventQueueTests
{
    private static ScreenCursor Cursor(int hot) => new(CursorKind.Shape, hot, 0, 1, 1, [1, 2, 3, 4]);

    private static List<ScreenEvent> Drain(ScreenEventQueue queue)
    {
        var all = new List<ScreenEvent>();
        while (queue.Reader.TryRead(out var evt))
        {
            all.Add(evt);
        }

        return all;
    }

    [Fact]
    public void A_flood_of_cursor_shapes_leaves_only_the_newest()
    {
        var queue = new ScreenEventQueue();
        for (var i = 0; i < 100_000; i++)
        {
            queue.Writer.TryWrite(Cursor(i));
        }

        var all = Drain(queue);
        var cursor = Assert.Single(all);
        Assert.Equal(99_999, Assert.IsType<ScreenCursor>(cursor).HotX);
    }

    [Fact]
    public void A_flood_of_clipboard_pictures_and_texts_keeps_one_of_each_and_the_newest()
    {
        var queue = new ScreenEventQueue();
        for (var i = 0; i < 200; i++)
        {
            queue.Writer.TryWrite(new ScreenClipboardImage(1, new byte[1024 * 1024]));
            queue.Writer.TryWrite(new ScreenClipboardText("t" + i));
        }

        queue.Writer.TryWrite(new ScreenClipboardImage(2, [9]));
        var all = Drain(queue);
        Assert.Equal(2, all.Count);
        Assert.Equal(2, all.OfType<ScreenClipboardImage>().Single().Format);
        Assert.Equal("t199", all.OfType<ScreenClipboardText>().Single().Text);
    }

    [Fact]
    public void Other_events_keep_their_order_and_a_new_shape_after_reading_is_delivered_again()
    {
        var queue = new ScreenEventQueue();
        queue.Writer.TryWrite(new ScreenSize(1, 1));
        queue.Writer.TryWrite(Cursor(1));
        queue.Writer.TryWrite(new ScreenSize(2, 2));
        queue.Writer.TryWrite(Cursor(2));
        var first = Drain(queue);
        Assert.Equal(3, first.Count);
        Assert.IsType<ScreenSize>(first[0]);
        Assert.Equal(2, Assert.IsType<ScreenCursor>(first[1]).HotX);
        Assert.IsType<ScreenSize>(first[2]);

        queue.Writer.TryWrite(Cursor(3));
        Assert.Equal(3, Assert.IsType<ScreenCursor>(Assert.Single(Drain(queue))).HotX);
    }

    [Fact]
    public async Task Waiting_readers_wake_up_and_the_end_of_the_queue_completes_the_reader()
    {
        var queue = new ScreenEventQueue();
        var wait = queue.Reader.WaitToReadAsync().AsTask();
        queue.Writer.TryWrite(Cursor(5));
        Assert.True(await wait);
        queue.Writer.TryComplete();
        Assert.Equal(5, Assert.IsType<ScreenCursor>(await queue.Reader.ReadAsync()).HotX);
        Assert.False(await queue.Reader.WaitToReadAsync());
    }
}

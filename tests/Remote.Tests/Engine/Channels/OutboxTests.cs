using Remote.Integrations.Display.Rdp.Channels;

namespace Remote.Tests.Engine.ChannelsTests;

/// <summary>The queue of a channel is flushed by whoever queued; two threads that miss each other by a moment must not leave a message lying (a download from the machine stood still, 24 Dec 2026).</summary>
public sealed class OutboxTests
{
    [Fact]
    public async Task Two_threads_that_answer_each_other_never_leave_a_message_lying()
    {
        const int messages = 200_000;
        var box = new Outbox();
        var seen = 0;
        void Send(ReadOnlyMemory<byte> message) => Volatile.Write(ref seen, BitConverter.ToInt32(message.Span));

        // each thread sends its next message as soon as the one of the other is out, so one queues while the other just stops sending
        bool Side(int first)
        {
            for (var i = first; i <= messages; i += 2)
            {
                var since = Environment.TickCount64;
                while (Volatile.Read(ref seen) < i - 1)
                {
                    if (Environment.TickCount64 - since > 10_000)
                    {
                        return false;
                    }

                    Thread.SpinWait(1);
                }

                box.Add(BitConverter.GetBytes(i));
                box.Flush(Send, null, "test");
            }

            return true;
        }

        var sides = await Task.WhenAll(Task.Factory.StartNew(() => Side(1), TaskCreationOptions.LongRunning), Task.Factory.StartNew(() => Side(2), TaskCreationOptions.LongRunning));

        Assert.True(sides[0] && sides[1], $"message {seen + 1} was queued and never sent");
        Assert.Equal(messages, seen);
    }
}

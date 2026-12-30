using System.Buffers;
using System.IO.Pipelines;
using System.Net.WebSockets;

namespace Remote.Tests.Engine.StreamTests;

/// <summary>A browser in memory in front of the relay: the two ends of a WebSocket, and what the tests read from it.</summary>
internal sealed class RelayBrowser : IDisposable
{
    private readonly Pipe _up = new();          // browser -> server
    private readonly Pipe _down = new();        // server -> browser

    public RelayBrowser()
    {
        Server = WebSocket.CreateFromStream(new Duplex(_up.Reader, _down.Writer), new WebSocketCreationOptions { IsServer = true });
        Client = WebSocket.CreateFromStream(new Duplex(_down.Reader, _up.Writer), new WebSocketCreationOptions { IsServer = false });
    }

    public WebSocket Server { get; }

    public WebSocket Client { get; }

    /// <summary>The next message of the server, or null when it closed (the close is answered, as a browser does).</summary>
    public async Task<byte[]?> ReadAsync(CancellationToken ct)
    {
        var buffer = new byte[256 * 1024];
        var used = 0;
        while (true)
        {
            ValueWebSocketReceiveResult result;
            try { result = await Client.ReceiveAsync(buffer.AsMemory(used), ct); }
            catch (WebSocketException) { return null; }
            if (result.MessageType == WebSocketMessageType.Close)
            {
                if (Client.State == WebSocketState.CloseReceived) await Client.CloseOutputAsync(WebSocketCloseStatus.NormalClosure, null, ct);
                return null;
            }

            used += result.Count;
            if (result.EndOfMessage) return buffer[..used];
        }
    }

    /// <summary>Reads to the end and gives back the error the server said, or (0, "") when it said none.</summary>
    public async Task<(int Code, string Text)> ErrorAsync(CancellationToken ct)
    {
        var said = (Code: 0, Text: "");
        while (await ReadAsync(ct) is { } message)
        {
            if (message[0] == ScreenProtocol.ToBrowserError) said = ((message[1] << 8) | message[2], System.Text.Encoding.UTF8.GetString(message, 3, message.Length - 3));
        }

        return said;
    }

    public void Dispose()
    {
        Server.Dispose();
        Client.Dispose();
    }

    private sealed class Duplex(PipeReader read, PipeWriter write) : Stream
    {
        public override bool CanRead => true;
        public override bool CanSeek => false;
        public override bool CanWrite => true;
        public override long Length => throw new NotSupportedException();
        public override long Position { get => throw new NotSupportedException(); set => throw new NotSupportedException(); }
        public override void Flush() { }
        public override int Read(byte[] buffer, int offset, int count) => throw new NotSupportedException();
        public override long Seek(long offset, SeekOrigin origin) => throw new NotSupportedException();
        public override void SetLength(long value) => throw new NotSupportedException();
        public override void Write(byte[] buffer, int offset, int count) => throw new NotSupportedException();

        public override async ValueTask<int> ReadAsync(Memory<byte> buffer, CancellationToken ct = default)
        {
            var result = await read.ReadAsync(ct);
            var data = result.Buffer;
            var count = (int)Math.Min(buffer.Length, data.Length);
            data.Slice(0, count).CopyTo(buffer.Span);
            read.AdvanceTo(data.GetPosition(count));
            return count == 0 && result.IsCompleted ? 0 : count;
        }

        public override async ValueTask WriteAsync(ReadOnlyMemory<byte> buffer, CancellationToken ct = default) => await write.WriteAsync(buffer, ct);
    }
}

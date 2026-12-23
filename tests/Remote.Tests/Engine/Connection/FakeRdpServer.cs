using System.Buffers.Binary;
using System.Net;
using System.Net.Security;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;

namespace Remote.Tests.Engine.ConnectionTests;

/// <summary>
/// A small RDP server for the connect sequence: the X.224 answer with a protocol of the test's choosing, TLS with a certificate of its own, the MCS
/// connect, the Client Info (kept for the test to look at), and then whatever the test plays. It answers like a server only as far as the test needs.
/// </summary>
internal sealed class FakeRdpServer : IDisposable
{
    public const uint Ssl = 0x1;

    private readonly TcpListener _listener = new(IPAddress.Loopback, 0);
    private readonly CancellationTokenSource _stop = new();
    private readonly X509Certificate2 _certificate = NewCertificate();
    private readonly TaskCompletionSource<byte[]> _clientInfo = new(TaskCreationOptions.RunContinuationsAsynchronously);

    /// <summary>The protocol the server picks in its answer to the connection request.</summary>
    public uint SelectedProtocol { get; init; } = Ssl;

    /// <summary>Accepts the connection and then neither reads nor writes.</summary>
    public bool Silent { get; init; }

    /// <summary>Played on the TLS stream once the Client Info has come (after the licence message, which is sent first).</summary>
    public Func<Stream, Task>? Script { get; init; }

    /// <summary>The fingerprint of the certificate this server shows ("SHA256:AB:...").</summary>
    public string Fingerprint => Remote.Integrations.Display.CertificateFingerprint.Of(_certificate);

    public int Port => ((IPEndPoint)_listener.LocalEndpoint).Port;

    /// <summary>How far the last connection came: a test that waits for ever says it (seen three times on GitHub in Dec 2026, never here in 470 runs).</summary>
    public string Step { get; private set; } = "nobody connected";

    /// <summary>The payload of the Client Info message the client sent.</summary>
    public Task<byte[]> ClientInfo => _clientInfo.Task;

    public FakeRdpServer()
    {
        _listener.Start();
        _ = Task.Run(AcceptAsync);
    }

    private async Task AcceptAsync()
    {
        while (!_stop.IsCancellationRequested)
        {
            TcpClient client;
            try { client = await _listener.AcceptTcpClientAsync(_stop.Token); }
            catch (Exception) { return; }
            _ = Task.Run(() => ServeAsync(client));
        }
    }

    private async Task ServeAsync(TcpClient client)
    {
        using (client)
        {
            try
            {
                if (Silent)
                {
                    await Task.Delay(Timeout.Infinite, _stop.Token);
                    return;
                }

                Step = "accepted, waiting for the connection request";
                var network = client.GetStream();
                await ReadTpktAsync(network);
                byte[] confirm = [0x03, 0x00, 0x00, 0x13, 0x0E, 0xD0, 0x00, 0x00, 0x12, 0x34, 0x00, 0x02, 0x00, 0x08, 0x00, 0, 0, 0, 0];
                BinaryPrimitives.WriteUInt32LittleEndian(confirm.AsSpan(15), SelectedProtocol);
                await network.WriteAsync(confirm, _stop.Token);

                Step = "TLS handshake";
                await using var tls = new SslStream(network, false);
                await tls.AuthenticateAsServerAsync(_certificate);

                Step = "waiting for the MCS connect";
                await ReadTpktAsync(tls);
                await tls.WriteAsync(ConnectResponse(), _stop.Token);

                Step = "waiting for attach user and the joins";
                // Erect Domain, Attach User, then a join for the user channel and one for the session's channel.
                await ReadTpktAsync(tls);
                await ReadTpktAsync(tls);
                await tls.WriteAsync(new byte[] {0x03, 0x00, 0x00, 0x0B, 0x02, 0xF0, 0x80, 0x2C, 0x00, 0x00, 0x00}, _stop.Token);
                for (var i = 0; i < 2; i++)
                {
                    await ReadTpktAsync(tls);
                    await tls.WriteAsync(new byte[] {0x03, 0x00, 0x00, 0x0F, 0x02, 0xF0, 0x80, 0x3C, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00}, _stop.Token);
                }

                Step = "waiting for the client info";
                var info = await ReadTpktAsync(tls);
                _clientInfo.TrySetResult(ClientInfoPayload(info));

                // "No licence needed", as a server without licensing says it.
                await tls.WriteAsync(Indication([0x80, 0x00, 0x00, 0x00, 0xFF, 0x03, 0x10, 0x00, 0x07, 0x00, 0x00, 0x00, 0x02, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00]), _stop.Token);
                Step = "licence sent, playing the script";
                if (Script is { } script)
                {
                    await script(tls);
                }

                Step = "everything sent";

                await Task.Delay(Timeout.Infinite, _stop.Token);
            }
            catch (Exception exception) when (exception is IOException or OperationCanceledException or ObjectDisposedException or System.Security.Authentication.AuthenticationException)
            {
                Step += ", ended by " + exception.GetType().Name;
                _clientInfo.TrySetCanceled();
            }
        }
    }

    private static async Task<byte[]> ReadTpktAsync(Stream stream)
    {
        var header = new byte[4];
        await stream.ReadExactlyAsync(header);
        var message = new byte[BinaryPrimitives.ReadUInt16BigEndian(header.AsSpan(2))];
        header.CopyTo(message, 0);
        await stream.ReadExactlyAsync(message.AsMemory(4));
        return message;
    }

    // TPKT, X.224 data, MCS send data request (0x64, initiator, channel, flags), the length (one byte or two), the payload.
    private static byte[] ClientInfoPayload(byte[] message) => (message[13] & 0x80) != 0 ? message[15..] : message[14..];

    // An MCS send data indication on the session's channel (1003), as the server sends its messages.
    public static byte[] Indication(ReadOnlySpan<byte> payload)
    {
        var lengthBytes = payload.Length < 0x80 ? 1 : 2;
        var total = 7 + 6 + lengthBytes + payload.Length;
        var message = new byte[total];
        message[0] = 0x03;
        BinaryPrimitives.WriteUInt16BigEndian(message.AsSpan(2), (ushort)total);
        message[4] = 0x02;
        message[5] = 0xF0;
        message[6] = 0x80;
        message[7] = 0x68;
        BinaryPrimitives.WriteUInt16BigEndian(message.AsSpan(8), 0);
        BinaryPrimitives.WriteUInt16BigEndian(message.AsSpan(10), 1003);
        message[12] = 0x70;
        if (lengthBytes == 1)
        {
            message[13] = (byte)payload.Length;
        }
        else
        {
            BinaryPrimitives.WriteUInt16BigEndian(message.AsSpan(13), (ushort)(payload.Length | 0x8000));
        }

        payload.CopyTo(message.AsSpan(13 + lengthBytes));
        return message;
    }

    /// <summary>A share control message (type as in "Demand Active" 1, "Data" 7) in a data indication.</summary>
    public static byte[] ShareControl(int type, ReadOnlySpan<byte> body)
    {
        var message = new byte[6 + body.Length];
        BinaryPrimitives.WriteUInt16LittleEndian(message.AsSpan(0), (ushort)message.Length);
        BinaryPrimitives.WriteUInt16LittleEndian(message.AsSpan(2), (ushort)(type | 0x10));
        BinaryPrimitives.WriteUInt16LittleEndian(message.AsSpan(4), 1002);
        body.CopyTo(message.AsSpan(6));
        return Indication(message);
    }

    /// <summary>A Demand Active without any capability set (the client then keeps the size it asked for).</summary>
    public static byte[] DemandActive() => ShareControl(1, [0x01, 0x02, 0x03, 0x04, 0x00, 0x00, 0x04, 0x00, 0x00, 0x00, 0x00, 0x00]);

    /// <summary>A data message of the given type (0x28 is the Font Map).</summary>
    public static byte[] Data(byte type) => ShareControl(7, [0x01, 0x02, 0x03, 0x04, 0x00, 0x01, 0x04, 0x00, type, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00]);

    /// <summary>A data message of the given type with its content.</summary>
    public static byte[] Data(byte type, ReadOnlySpan<byte> content) => ShareControl(7, [0x01, 0x02, 0x03, 0x04, 0x00, 0x01, (byte)(content.Length + 4), (byte)((content.Length + 4) >> 8), type, 0x00, 0x00, 0x00, .. content]);

    /// <summary>A Demand Active with the bitmap capability set only: the server's bits a pixel and desktop size.</summary>
    public static byte[] DemandActive(int bitsPerPixel, int width, int height) => ShareControl(1,
    [
        0x01, 0x02, 0x03, 0x04, 0x00, 0x00, 0x20, 0x00, 0x01, 0x00, 0x00, 0x00,
        0x02, 0x00, 0x1C, 0x00, (byte)bitsPerPixel, 0x00, 0x01, 0x00, 0x01, 0x00, 0x01, 0x00, (byte)width, (byte)(width >> 8), (byte)height, (byte)(height >> 8),
        0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00,
    ]);

    // The MCS connect response with a conference answer that carries no encryption and no channels, built the way Windows servers build theirs.
    private static byte[] ConnectResponse()
    {
        byte[] blocks =
        [
            0x02, 0x0C, 0x0C, 0x00, 0, 0, 0, 0, 0, 0, 0, 0,
            0x03, 0x0C, 0x08, 0x00, 0xEB, 0x03, 0x00, 0x00,
        ];
        byte[] gcc = [0x00, 0x05, 0x00, 0x14, 0x7C, 0x00, 0x01, (byte)(13 + 1 + blocks.Length), 0x14, 0x76, 0x0A, 0x01, 0x01, 0x00, 0x01, 0xC0, 0x00, 0x4D, 0x63, 0x44, 0x6E, (byte)blocks.Length, .. blocks];
        byte[] content =
        [
            0x0A, 0x01, 0x00,
            0x02, 0x01, 0x00,
            0x30, 0x1A, .. new byte[0x1A],
            0x04, 0x82, (byte)(gcc.Length >> 8), (byte)gcc.Length, .. gcc,
        ];
        var total = 7 + 5 + content.Length;
        byte[] message = [0x03, 0x00, (byte)(total >> 8), (byte)total, 0x02, 0xF0, 0x80, 0x7F, 0x66, 0x82, (byte)(content.Length >> 8), (byte)content.Length, .. content];
        return message;
    }

    private static X509Certificate2 NewCertificate()
    {
        using var key = RSA.Create(2048);
        var request = new CertificateRequest("CN=fake-rdp.example.com", key, HashAlgorithmName.SHA256, RSASignaturePadding.Pkcs1);
        using var made = request.CreateSelfSigned(DateTimeOffset.UtcNow.AddDays(-1), DateTimeOffset.UtcNow.AddDays(1));
        return X509CertificateLoader.LoadPkcs12(made.Export(X509ContentType.Pfx), null);
    }

    public void Dispose()
    {
        _stop.Cancel();
        _listener.Stop();
        _certificate.Dispose();
    }
}

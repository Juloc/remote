using System.Net.Security;
using System.Security.Cryptography.X509Certificates;
using System.Security.Cryptography;
using System.Text;
using Remote.Integrations.Display.Rdp;

namespace Remote.Integrations.Display.Vnc;

// The way in: version, security (none, password, the Mac sign-in, VeNCrypt over TLS with a certificate), ClientInit and ServerInit.
public sealed partial class VncClient
{
    internal const int SecurityNone = 1, SecurityVnc = 2, SecurityVeNCrypt = 19, SecurityApple = 30;
    internal const int VeNCryptX509None = 260, VeNCryptX509Vnc = 261, VeNCryptX509Plain = 262;

    private const int MaxSide = 8192;

    // two copies of the picture are kept (64 MB each at most, PictureLimits)
    internal static bool SizeOk(int width, int height) => width is >= 1 and <= MaxSide && height is >= 1 and <= MaxSide && (long)width * height <= PictureLimits.MaxPixels;

    // Connects and signs in; returns when the server has told how large its desktop is and the first picture has been asked for.
    public async Task ConnectAsync(CancellationToken cancellationToken)
    {
        using var limit = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken, _closing.Token);
        limit.CancelAfter(_options.ConnectTimeout);
        try
        {
            var avoidVeNCrypt = false;
            while (true)
            {
                // The one door to the target (SEC-09, decision 24): the base's guard looks the name up, judges every address and connects to a checked one; a refusal throws before any byte is sent.
                _network = await Base.Web.Net.Outbound.ConnectAsync(_options.Host, _options.Port, _options.Network, limit.Token);
                SilentLine.Watch(_network);
                _socket = (_network as System.Net.Sockets.NetworkStream)?.Socket;
                _stream = _network;
                _reader = new RfbReader(_stream);
                // The handshake reads blocking; the registration closes the socket when the time is up or the caller gives up.
                using var abort = limit.Token.Register(Abort);
                try
                {
                    // A thread of its own: the handshake blocks on reads, and the pool must not be held up by that
                    var skip = avoidVeNCrypt;
                    await Task.Factory.StartNew(() => Handshake(skip, limit.Token), CancellationToken.None, TaskCreationOptions.LongRunning, TaskScheduler.Default);
                    break;
                }
                catch (VncFallbackException) when (!avoidVeNCrypt)
                {
                    // Once VeNCrypt is chosen there is no way back to the password method on the same connection: close and connect again, for this attempt only.
                    _log?.Invoke("VNC: the server's VeNCrypt offers no certificate (TLS without one is not supported); reconnecting with the VNC password method");
                    Abort();
                    avoidVeNCrypt = true;
                }
            }

            _writer = Task.Run(WriteLoopAsync, CancellationToken.None);
            SendSetup();
        }
        catch (Exception exception) when (exception is not RdpException)
        {
            throw Explain(exception, cancellationToken);
        }
    }

    private void Handshake(bool avoidVeNCrypt, CancellationToken cancellationToken)
    {
        var stream = _stream!;
        var reader = _reader!;
        var banner = reader.Bytes(12);
        var minor = ParseVersion(banner);
        ProtocolVersion = "3." + minor;
        stream.Write(Encoding.ASCII.GetBytes($"RFB 003.00{minor}\n"));
        stream.Flush();

        var types = ReadSecurityTypes(reader, minor);
        var hasPassword = _options.Password.Length > 0;
        var hasUser = _options.UserName.Length > 0;
        if (RequireCertificate && !types.Contains((byte)SecurityVeNCrypt))
        {
            throw EncryptionGone();
        }

        var type = RequireCertificate ? SecurityVeNCrypt : ChooseSecurity(types, hasPassword, avoidVeNCrypt, hasUser);
        // VeNCrypt that turns out to have no certificate may be left for the password method, if the server offered it (the first attempt only)
        _canFallBack = !RequireCertificate && hasPassword && !avoidVeNCrypt && minor >= 7 && (types.Contains((byte)SecurityVnc) || (hasUser && types.Contains((byte)SecurityApple)));
        if (minor >= 7)
        {
            stream.WriteByte((byte)type);
            stream.Flush();
        }

        SecurityType = type;
        Authenticate(type, minor, cancellationToken);

        // ClientInit: whether the desktop may be shared with other viewers
        _stream!.WriteByte(_options.Exclusive ? (byte)0 : (byte)1);
        _stream.Flush();

        // ServerInit: size, the server's pixel format (replaced by ours right away), name
        var width = _reader!.U16();
        var height = _reader.U16();
        _reader.Skip(16);
        DesktopName = _reader.Text(256);
        if (width < 1 || height < 1)
        {
            throw new RdpException($"The VNC desktop is {width} x {height}, which Remote does not take.");
        }

        if (!SizeOk(width, height))
        {
            throw PictureLimits.TooLarge(width, height);
        }

        Allocate(width, height);
        _log?.Invoke($"VNC {ProtocolVersion}, security {type}/{SecuritySubType}, desktop \"{DesktopName}\" {width} x {height}");
    }

    // "RFB 003.008\n" -> the minor version to use: 8, 7 or 3 (versions in between, 3.4 to 3.6, are 3.3 by the specification; newer ones are 3.8).
    internal static int ParseVersion(ReadOnlySpan<byte> banner)
    {
        if (banner.Length != 12 || !banner[..4].SequenceEqual("RFB "u8) || banner[7] != (byte)'.' || banner[11] != (byte)'\n'
            || !int.TryParse(Encoding.ASCII.GetString(banner.Slice(4, 3)), out var major) || !int.TryParse(Encoding.ASCII.GetString(banner.Slice(8, 3)), out var minor))
        {
            throw new RdpException("The server did not answer like a VNC server.");
        }

        if (major < 3)
        {
            throw new RdpException("The VNC server is too old (protocol version " + major + "." + minor + ").");
        }

        if (major > 3 || minor >= 8)
        {
            return 8;
        }

        return minor == 7 ? 7 : 3;
    }

    private static byte[] ReadSecurityTypes(RfbReader reader, int minor)
    {
        if (minor == 3)
        {
            var single = reader.U32();
            if (single == 0)
            {
                throw new RdpException("The VNC server refused the connection: " + reader.Text());
            }

            return single > 255 ? [] : [(byte)single];
        }

        var count = reader.U8();
        if (count == 0)
        {
            throw new RdpException("The VNC server refused the connection: " + reader.Text());
        }

        return reader.Bytes(count);
    }

    // The most wanted of what the server offers: with a password VeNCrypt (TLS) first, then the classic sign-in, then none (decision 27); without one none first.
    // With a user name and a password the Mac sign-in (30) comes before the classic password, which knows no user (decision 37); without a user name it is never taken.
    // After a VeNCrypt that offered no certificate (VncFallbackException) the retry of that connect attempt skips VeNCrypt (avoidVeNCrypt).
    // A server that offers only what this client cannot do (RSA-AES, ...) gets a message that names the types.
    internal static int ChooseSecurity(ReadOnlySpan<byte> offered, bool hasPassword, bool avoidVeNCrypt = false, bool hasUser = false)
    {
        int[] order = !hasPassword ? [SecurityNone, SecurityVeNCrypt]
            : hasUser ? [SecurityVeNCrypt, SecurityApple, SecurityVnc, SecurityNone]
            : [SecurityVeNCrypt, SecurityVnc, SecurityNone];
        foreach (var wanted in order)
        {
            if (offered.Contains((byte)wanted) && !(avoidVeNCrypt && wanted == SecurityVeNCrypt))
            {
                return wanted;
            }
        }

        // a password is missing for a sign-in that could be done: the Mac's when there is a user name or nothing else is offered
        var apple = offered.Contains((byte)SecurityApple);
        if (!hasPassword && offered.Contains((byte)SecurityVnc) && !(hasUser && apple))
        {
            throw new RdpException("The VNC server asks for a password.", true) { IsCredentialsMissing = true };
        }

        if (apple)
        {
            throw new RdpException("This VNC server (a Mac, for example) signs in with a user name and a password. Enter both.", true) { IsCredentialsMissing = true, IsUserNameSignIn = true };
        }

        throw new RdpException("The VNC server offers only sign-in types Remote does not support (type " + string.Join(", ", offered.ToArray()) + "). Supported: no sign-in, VNC password, Mac user name and password, VeNCrypt with a certificate.");
    }

    private void Authenticate(int type, int minor, CancellationToken cancellationToken)
    {
        switch (type)
        {
            case SecurityNone:
                // 3.8 answers with a result even for "none"; before that the session simply begins
                if (minor >= 8)
                {
                    ReadSecurityResult(minor);
                }

                return;
            case SecurityVnc:
                AnswerChallenge();
                ReadSecurityResult(minor);
                return;
            case SecurityApple:
                AppleLogin();
                ReadSecurityResult(minor);
                return;
            case SecurityVeNCrypt:
                VeNCrypt(minor, cancellationToken);
                return;
            default:
                throw new RdpException("The VNC security type " + type + " is not supported.");
        }
    }

    // The classic sign-in: 16 random bytes come, the DES of them with the password as the key goes back.
    private void AnswerChallenge()
    {
        var challenge = _reader!.Bytes(16);
        _stream!.Write(VncDes.Response(_options.Password, challenge));
        _stream.Flush();
    }

    // The Mac sign-in (AppleSignIn): generator, key length, prime and the server's public key come, the encrypted credentials and our key go back.
    private void AppleLogin()
    {
        var generator = _reader!.U16();
        var size = _reader.U16();
        AppleSignIn.CheckKeyLength(size);
        var prime = _reader.Bytes(size);
        var serverKey = _reader.Bytes(size);
        _stream!.Write(AppleSignIn.Answer(generator, prime, serverKey, _options.UserName, _options.Password));
        _stream.Flush();
    }

    private void ReadSecurityResult(int minor)
    {
        var result = _reader!.U32();
        if (result == 0)
        {
            return;
        }

        var reason = minor >= 8 ? _reader.Text() : "";
        var named = SecurityType == SecurityApple || (SecuritySubType == VeNCryptX509Plain && _options.UserName.Length > 0);
        var refused = named ? "The VNC server did not accept the user name and password." : "The VNC server did not accept the password.";
        throw new RdpException(reason.Length > 0 ? "The VNC server did not accept the sign-in: " + reason : result == 2 ? "The VNC server turned the sign-in away (too many failed tries)." : refused, true) { IsUserNameSignIn = named };
    }

    // VeNCrypt 0.2: both sides name a sub-type; with a certificate the connection is wrapped in TLS before anything secret goes over it.
    // TLS without a certificate (anonymous Diffie-Hellman) cannot be done with the TLS of .NET and is reported as not supported.
    private void VeNCrypt(int minor, CancellationToken cancellationToken)
    {
        var stream = _stream!;
        var reader = _reader!;
        var major = reader.U8();
        var minorVersion = reader.U8();
        if (major == 0 && minorVersion < 2)
        {
            throw new RdpException("The VNC server speaks an old VeNCrypt (0." + minorVersion + "), which is not supported.");
        }

        stream.Write([0, 2]);
        stream.Flush();
        if (reader.U8() != 0)
        {
            throw new RdpException("The VNC server did not accept VeNCrypt 0.2.");
        }

        var count = reader.U8();
        var subtypes = new List<int>();
        for (var i = 0; i < count; i++)
        {
            subtypes.Add(reader.I32());
        }

        var certificateTypes = subtypes.Any(t => t is VeNCryptX509None or VeNCryptX509Vnc or VeNCryptX509Plain);
        if (RequireCertificate && !certificateTypes)
        {
            throw EncryptionGone();
        }

        if (_canFallBack && !certificateTypes)
        {
            throw new VncFallbackException();
        }

        var subtype = ChooseVeNCrypt(subtypes, _options.Password.Length > 0, _options.UserName.Length > 0);
        SecuritySubType = subtype;
        var choice = new byte[4];
        System.Buffers.Binary.BinaryPrimitives.WriteInt32BigEndian(choice, subtype);
        stream.Write(choice);
        stream.Flush();
        if (reader.U8() != 1)
        {
            throw new RdpException("The VNC server did not accept the VeNCrypt sign-in type.");
        }

        // Nothing may be waiting in the reader: the next bytes of the server are TLS
        if (reader.Buffered != 0)
        {
            throw new VncProtocolException("data before the TLS handshake");
        }

        var ssl = new SslStream(stream, false, (_, certificate, _, errors) =>
        {
            if (_options.CertificateCheck is { } check)
            {
                if (certificate is null)
                {
                    _certificateRefused = true;
                    return false;
                }

                _presentedFingerprint = CertificateFingerprint.Of(certificate);
                if (check(_presentedFingerprint))
                {
                    return true;
                }

                _certificateDeclined = true;
                return false;
            }

            if (_options.IgnoreCertificate || errors == SslPolicyErrors.None)
            {
                return true;
            }

            _certificateRefused = true;
            return false;
        });
        _stream = ssl;
        ssl.AuthenticateAsClient(new SslClientAuthenticationOptions
        {
            TargetHost = _options.Host,
            CertificateRevocationCheckMode = X509RevocationMode.NoCheck,
        });
        _reader = new RfbReader(ssl);

        switch (subtype)
        {
            case VeNCryptX509None:
                break;
            case VeNCryptX509Vnc:
                AnswerChallenge();
                break;
            default:
            {
                // Plain: user name and password, each with its length in front (over TLS)
                var user = Encoding.UTF8.GetBytes(_options.UserName);
                var password = Encoding.UTF8.GetBytes(_options.Password);
                var message = new byte[8 + user.Length + password.Length];
                System.Buffers.Binary.BinaryPrimitives.WriteInt32BigEndian(message, user.Length);
                System.Buffers.Binary.BinaryPrimitives.WriteInt32BigEndian(message.AsSpan(4), password.Length);
                user.CopyTo(message, 8);
                password.CopyTo(message, 8 + user.Length);
                ssl.Write(message);
                ssl.Flush();
                break;
            }
        }

        ReadSecurityResult(minor);
    }

    internal static int ChooseVeNCrypt(IReadOnlyList<int> offered, bool hasPassword, bool hasUser)
    {
        if (hasPassword && hasUser && offered.Contains(VeNCryptX509Plain))
        {
            return VeNCryptX509Plain;
        }

        if (hasPassword && offered.Contains(VeNCryptX509Vnc))
        {
            return VeNCryptX509Vnc;
        }

        if (hasPassword && offered.Contains(VeNCryptX509Plain))
        {
            return VeNCryptX509Plain;
        }

        if (offered.Contains(VeNCryptX509None))
        {
            return VeNCryptX509None;
        }

        if (!hasPassword && (offered.Contains(VeNCryptX509Vnc) || offered.Contains(VeNCryptX509Plain)))
        {
            throw new RdpException("The VNC server asks for a password.", true) { IsCredentialsMissing = true };
        }

        throw new RdpException("The VNC server offers VeNCrypt only without a certificate (types " + string.Join(", ", offered) + "), which Remote does not support. Turn on the X509 variants (X509Vnc or X509Plain) on the server, or use the plain VNC password.");
    }

    private static RdpException EncryptionGone() =>
        new("The VNC computer no longer offers the encrypted way its remembered certificate belongs to. Nothing was sent.") { IsEncryptionGone = true };

    // Raised inside VeNCrypt when the server offers no certificate-based TLS but also the VNC password method; ConnectAsync answers it with one reconnect.
    private sealed class VncFallbackException : Exception;

    private void Allocate(int width, int height)
    {
        lock (FrameLock)
        {
            Width = width;
            Height = height;
            // Both buffers keep their capacity: a new array only when the new size needs more pixels than they hold (the array may be longer than the
            // picture; readers use Width * 4 as the stride).
            Framebuffer = RfbCanvas.Buffer(Framebuffer, checked(width * height * 4));
        }

        _back = new RfbCanvas(width, height, _back.Pixels);
    }

    // SetPixelFormat (32 bits a pixel, 24 of colour, blue in the lowest byte, little endian: the framebuffer's BGRX), SetEncodings, and the first picture.
    private void SendSetup()
    {
        var format = new byte[20];
        format[0] = 0;                       // SetPixelFormat
        format[4] = 32;                      // bits per pixel
        format[5] = 24;                      // depth
        format[6] = 0;                       // little endian
        format[7] = 1;                       // true colour
        format[8] = 0; format[9] = 255;      // red max
        format[10] = 0; format[11] = 255;    // green max
        format[12] = 0; format[13] = 255;    // blue max
        format[14] = 16;                     // red shift
        format[15] = 8;                      // green shift
        format[16] = 0;                      // blue shift
        Send(format);

        var encodings = _options.Encodings ?? DefaultEncodings;
        var message = new byte[4 + encodings.Length * 4];
        message[0] = 2;
        System.Buffers.Binary.BinaryPrimitives.WriteUInt16BigEndian(message.AsSpan(2), (ushort)encodings.Length);
        for (var i = 0; i < encodings.Length; i++)
        {
            System.Buffers.Binary.BinaryPrimitives.WriteInt32BigEndian(message.AsSpan(4 + i * 4), encodings[i]);
        }

        Send(message);
        RequestUpdate(false);
    }

    internal const int EncodingCursor = -239, EncodingDesktopSize = -223, EncodingExtendedDesktopSize = -308, EncodingLastRect = -224;
    internal const int EncodingExtendedClipboard = unchecked((int)0xC0A1E5CE);

    // Pseudo-encoding "compression level": -256 is level 0, -247 level 9. A middle level: less data without much work on the server.
    internal const int EncodingCompressionLevel = -256 + 5;

    // What is asked for, most wanted first. Tight comes first: a server picks by this order, TigerVNC, TightVNC and their kin encode it best and
    // it needs less data than ZRLE (a palette or one colour for each part of the picture); a server without Tight goes on to ZRLE. No JPEG
    // quality level (-32 to -23) is announced, so no server sends JPEG inside Tight.
    internal static readonly int[] DefaultEncodings =
    [
        VncDecoders.Tight, VncDecoders.Zrle, VncDecoders.Hextile, VncDecoders.Zlib, VncDecoders.Rre, VncDecoders.CopyRect, VncDecoders.Raw,
        EncodingCursor, EncodingExtendedDesktopSize, EncodingDesktopSize, EncodingLastRect, EncodingExtendedClipboard, EncodingCompressionLevel,
    ];

    private void RequestUpdate(bool incremental)
    {
        var request = new byte[10];
        request[0] = 3;
        request[1] = incremental ? (byte)1 : (byte)0;
        System.Buffers.Binary.BinaryPrimitives.WriteUInt16BigEndian(request.AsSpan(6), (ushort)Width);
        System.Buffers.Binary.BinaryPrimitives.WriteUInt16BigEndian(request.AsSpan(8), (ushort)Height);
        Send(request);
    }
}

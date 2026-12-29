namespace Remote.Integrations.Display.Rdp;

// Mouse and keyboard, to the server. Each call is one small message in the queue; nothing here waits. A move still waiting in the
// queue is replaced by the next one (SendQueue); buttons, the wheel and keys always go out as they came.
public sealed partial class RdpClient
{
    private const int EventScancode = 0;
    private const int EventMouse = 1;
    private const int EventMouseExtra = 2;
    private const int EventSync = 3;
    private const int EventUnicode = 4;

    // Where the pointer was asked to be; the edge of the desktop is applied when it is sent, because the size may become known (or change) after the move.
    private int _askedX;
    private int _askedY;

    // The desktop as the graphics pipeline draws it (0: it has not said). It can grow and shrink there without a new activation, and then Width and Height keep the size of the sign-in.
    private long _graphicsSize;

    /// <summary>The size of the desktop in the graphics pipeline (RDPGFX_RESET_GRAPHICS): from now on the pointer reaches all of it.</summary>
    public void SetGraphicsSize(int width, int height) => Volatile.Write(ref _graphicsSize, ((long)width << 32) | (uint)height);

    private (int X, int Y) Pointer()
    {
        var size = Volatile.Read(ref _graphicsSize);
        var (width, height) = size != 0 ? ((int)(size >> 32), (int)(uint)size) : (Width, Height);
        return (Math.Clamp(_askedX, 0, Math.Max(width - 1, 0)), Math.Clamp(_askedY, 0, Math.Max(height - 1, 0)));
    }

    public void MouseMove(int x, int y)
    {
        (_askedX, _askedY) = (x, y);
        var at = Pointer();
        Input(EventMouse, 0, 0x0800, at.X, at.Y, move: true);
    }

    // Buttons as browsers number them: 0 left, 1 middle, 2 right, 3 back, 4 forward.
    public void MouseButton(int button, bool down)
    {
        var (code, flags) = ButtonEvent(button, down);
        var at = Pointer();
        Input(code, 0, flags, at.X, at.Y);
    }

    // The event kind and the pointer flags of a button: left, middle and right are ordinary mouse events, back and forward are the extended ones (XBUTTON1, XBUTTON2).
    internal static (int Code, int Flags) ButtonEvent(int button, bool down)
    {
        var pressed = down ? 0x8000 : 0;
        if (button is 3 or 4)
        {
            return (EventMouseExtra, (button == 3 ? 0x0001 : 0x0002) | pressed);
        }

        var flag = button switch
        {
            0 => 0x1000,
            1 => 0x4000,
            _ => 0x2000,
        };
        return (EventMouse, flag | pressed);
    }

    // A turn of the wheel in the units Windows uses (120 a notch, finer steps are fine); more than one message can carry is split.
    // Vertical: positive is away from the user (up). Horizontal: positive is to the right.
    public void MouseWheel(int delta, bool horizontal)
    {
        var at = Pointer();
        foreach (var flags in WheelFlags(delta, horizontal))
        {
            Input(EventMouse, 0, flags, at.X, at.Y);
        }
    }

    internal static IEnumerable<int> WheelFlags(int delta, bool horizontal)
    {
        var axis = horizontal ? 0x0400 : 0x0200;
        for (var i = 0; delta != 0 && i < 20; i++)
        {
            var step = Math.Clamp(delta, -255, 255);
            yield return step < 0 ? axis | 0x0100 | ((0x100 + step) & 0xFF) : axis | (step & 0xFF);
            delta -= step;
        }
    }

    // A key by its scancode (set 1), as the keyboard itself would report it.
    public void Key(int scancode, bool extended, bool down)
    {
        Input(EventScancode, (down ? 0 : 0x01) | (extended ? 0x02 : 0), scancode & 0xFF, 0, 0);
    }

    // A character that no key of the server's layout has to exist for: pressed and released.
    public void Unicode(char unit)
    {
        Input(EventUnicode, 0, unit, 0, 0);
        Input(EventUnicode, 0x01, unit, 0, 0);
    }

    // Tells the server how the lock keys stand, so its idea of Caps Lock and Num Lock matches the viewer's.
    public void SyncLocks(bool scrollLock, bool numLock, bool capsLock)
    {
        Input(EventSync, (scrollLock ? 1 : 0) | (numLock ? 2 : 0) | (capsLock ? 4 : 0), 0, 0, 0);
    }

    private void Input(int code, int flags, int a, int x, int y, bool move = false)
    {
        if (!_active)
        {
            return;
        }

        if (_serverFastPathInput)
        {
            var message = FastPathInput(code, flags, a, x, y);
            if (move)
            {
                SendMove(message);
            }
            else
            {
                Send(message);
            }

            return;
        }

        SendData(0x1C, SlowPathInput(code, flags, a, x, y), move);
    }

    // Fast-path: one byte with the number of events, the length, then the event. A typed character is a Unicode event (a is the UTF-16 unit, flags 0 down, 1 up): it carries the
    // character itself and no key, so a dead key of the server's layout (^ ´ `) never waits for the next letter.
    internal static byte[] FastPathInput(int code, int flags, int a, int x, int y)
    {
        var size = code switch
        {
            EventScancode => 2,
            EventSync => 1,
            EventUnicode => 3,
            _ => 7,
        };
        var message = new WireWriter(2 + size);
        message.U8(1 << 2).U8(2 + size).U8((code << 5) | flags);
        switch (code)
        {
            case EventScancode:
                message.U8(a);
                break;
            case EventUnicode:
                message.U16(a);
                break;
            case EventMouse or EventMouseExtra:
                message.U16(a).U16(x).U16(y);
                break;
        }

        return message.ToArray();
    }

    // The classic form, for a server that does not take fast-path input: a time stamp, the kind, six bytes.
    internal static byte[] SlowPathInput(int code, int flags, int a, int x, int y)
    {
        var input = new WireWriter(16);
        input.U16(1).U16(0).U32(0);
        switch (code)
        {
            case EventScancode:
                input.U16(0x0004).U16(((flags & 0x01) != 0 ? 0x8000 : 0) | ((flags & 0x02) != 0 ? 0x0100 : 0)).U16(a).U16(0);
                break;
            case EventUnicode:
                input.U16(0x0005).U16((flags & 0x01) != 0 ? 0x8000 : 0).U16(a).U16(0);
                break;
            case EventSync:
                input.U16(0x0000).U16(0).U32((uint)flags);
                break;
            default:
                input.U16(code == EventMouse ? 0x8001 : 0x8002).U16(a).U16(x).U16(y);
                break;
        }

        return input.ToArray();
    }

    internal static byte[] UnicodeEvent(char unit, bool up, bool fastPath) =>
        fastPath ? FastPathInput(EventUnicode, up ? 0x01 : 0, unit, 0, 0) : SlowPathInput(EventUnicode, up ? 0x01 : 0, unit, 0, 0);
}

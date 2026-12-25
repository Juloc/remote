using System.Text;

namespace Remote.Integrations.Ssh;

/// <summary>
/// The last output of a kept shell, in memory only and capped (docs/SESSION-KEEP.md): the oldest is dropped, the shell is never held up. It is what a browser gets once when it attaches again. After something was dropped
/// the replay begins at a line, and the modes the dropped part had switched on (the second screen of vim or top, cursor keys, bracketed paste, mouse) are switched on again in front of it. Cleared when the session ends.
/// Not thread safe: the relay holds its own lock.
/// </summary>
internal sealed class TerminalRing(int capacity = TerminalRing.Capacity)
{
    public const int Capacity = 256 * 1024;

    // the private modes (CSI ? n h/l) a later output relies on
    private static readonly int[] Watched = [1, 25, 47, 1000, 1002, 1003, 1006, 1047, 1049, 2004];

    private byte[] _data = [];
    private int _start, _length;
    private bool _dropped;
    private readonly Dictionary<int, bool> _modes = [];
    private int _state;                 // 0 text, 1 after ESC, 2 after ESC [, 3 inside ESC [ ?
    private int _number;
    private readonly List<int> _numbers = [];

    public int Length => _length;

    public void Append(ReadOnlySpan<byte> bytes)
    {
        if (bytes.IsEmpty) return;
        Track(bytes);
        if (_data.Length == 0) _data = new byte[capacity];
        if (bytes.Length >= capacity)
        {
            _dropped |= _length > 0 || bytes.Length > capacity;
            bytes[^capacity..].CopyTo(_data);
            _start = 0; _length = capacity;
            return;
        }

        var over = _length + bytes.Length - capacity;
        if (over > 0) { _start = (_start + over) % capacity; _length -= over; _dropped = true; }
        var at = (_start + _length) % capacity;
        var first = Math.Min(bytes.Length, capacity - at);
        bytes[..first].CopyTo(_data.AsSpan(at));
        bytes[first..].CopyTo(_data);
        _length += bytes.Length;
    }

    /// <summary>A copy of what is kept, ready to be written to a fresh terminal.</summary>
    public byte[] Snapshot()
    {
        if (_length == 0) return [];
        var all = new byte[_length];
        var first = Math.Min(_length, capacity - _start);
        _data.AsSpan(_start, first).CopyTo(all);
        _data.AsSpan(0, _length - first).CopyTo(all.AsSpan(first));
        if (!_dropped) return all;
        var line = Array.IndexOf(all, (byte)'\n');
        var from = line >= 0 && line < all.Length - 1 ? line + 1 : 0;
        while (from < all.Length && (all[from] & 0xc0) == 0x80) from++;          // never in the middle of a character
        var head = new StringBuilder();
        foreach (var (mode, on) in _modes)
            if (on != (mode == 25)) head.Append("\x1b[?").Append(mode).Append(on ? 'h' : 'l');          // only what differs from a fresh terminal
        var front = Encoding.ASCII.GetBytes(head.ToString());
        var result = new byte[front.Length + all.Length - from];
        front.CopyTo(result, 0);
        all.AsSpan(from).CopyTo(result.AsSpan(front.Length));
        Array.Clear(all);
        return result;
    }

    public void Clear()
    {
        Array.Clear(_data);
        _data = [];
        _start = _length = 0;
        _dropped = false;
        _modes.Clear();
    }

    private void Track(ReadOnlySpan<byte> bytes)
    {
        foreach (var b in bytes)
        {
            switch (_state)
            {
                case 0: if (b == 0x1b) _state = 1; break;
                case 1: _state = b == '[' ? 2 : b == 0x1b ? 1 : 0; if (b == 'c') _modes.Clear(); break;
                case 2:
                    _state = b == '?' ? 3 : b == 0x1b ? 1 : 0;
                    _number = 0; _numbers.Clear();
                    break;
                default:
                    if (b is >= (byte)'0' and <= (byte)'9') { if (_number < 100_000) _number = _number * 10 + (b - '0'); }
                    else if (b == ';') { if (_numbers.Count < 16) _numbers.Add(_number); _number = 0; }
                    else
                    {
                        if (b is (byte)'h' or (byte)'l')
                        {
                            _numbers.Add(_number);
                            foreach (var n in _numbers) if (Watched.Contains(n)) _modes[n] = b == 'h';
                        }
                        _state = b == 0x1b ? 1 : 0;
                    }
                    break;
            }
        }
    }
}

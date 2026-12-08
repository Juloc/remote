# Decisions

One sentence each, with its reason.

1. **SSH.NET (MIT) is the one package beyond the base's list (CODE-02 exception).** The terminal needs an SSH client; SSH is cryptography and a protocol, and CODE-03 forbids writing those ourselves. It was decision 2 in JulOS and moved here with the engine (`src/Remote/Integrations/Ssh/`); it sits behind `ISshSession` and `ISftpSession`, so it can be swapped.
2. **`AllowUnsafeBlocks` in `Remote.csproj`.** H.264 goes through libopenh264 by P/Invoke with pointers into native memory (`Integrations/Display/Video/`); no other code uses unsafe.
3. **The engine was moved 1:1 from JulOS** (display: RDP, VNC, H.264, relay; terminal: SSH). Its German comments stay; its environment variables are now `REMOTE_*` (was `JULOS_*`).

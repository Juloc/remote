# Third-party parts of the engine

Only what the moved display and terminal engine (`src/Remote/Integrations/`) brings. The base's own packages are listed in the base.

- **Display engine code** in `Integrations/Display/Rdp/`, `Video/`, `Vnc/TightDecoder.cs` and `Vnc/AppleSignIn.cs`: MIT License, Copyright (c) 2026 Matthix. The licence text is `Integrations/Display/LICENSE-display-engine.txt` and stays with the code (see `Integrations/Display/NOTICE.md`).
- **OpenH264** (libopenh264, Ubuntu package `libopenh264-7`, loaded at run time for H.264): BSD 2-Clause License, Cisco Systems.
- **libva** (VA-API, packages `libva2` and `libva-drm2`, loaded at run time for hardware encoding on a graphics card): MIT License, Intel Corporation and contributors.
- **Intel Media Driver** (package `intel-media-va-driver`, driver for Intel graphics): MIT License and BSD 3-Clause License, Intel Corporation.
- **SSH.NET** (NuGet package `SSH.NET`, the terminal's SSH client): MIT License, SSH.NET contributors (CODE-02 exception, `DECISIONS.md` 1).

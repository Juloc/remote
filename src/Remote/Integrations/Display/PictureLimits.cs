using Remote.Integrations.Display.Rdp;

namespace Remote.Integrations.Display;

/// <summary>
/// What one picture of a remote desktop may take, for RDP and VNC alike. A session keeps the desktop in memory at four bytes a point (VNC twice), inside the one
/// memory limit of the app; a larger desktop is refused before memory is taken for it.
/// </summary>
internal static class PictureLimits
{
    /// <summary>4096 x 4096, a little more than two 4K screens side by side (7680 x 2160): 64 MB a copy.</summary>
    public const long MaxPixels = 4096L * 4096;

    /// <summary>The refusal of a desktop beyond the limit.</summary>
    public static RdpException TooLarge(int width, int height) =>
        new($"The desktop is {width} x {height}, more than Remote takes (at most {MaxPixels} points, about two 4K screens).") { TooLargeSize = $"{width} x {height}" };
}

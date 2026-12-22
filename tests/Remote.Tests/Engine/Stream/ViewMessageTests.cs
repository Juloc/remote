using Remote.Integrations.Display.Refine;

namespace Remote.Tests.Engine.StreamTests;

/// <summary>Message 19, how much of the picture the browser wants.</summary>
public sealed class ViewMessageTests
{
    [Theory]
    [InlineData(new byte[] { 19 }, -1, -1)]
    [InlineData(new byte[] { 19, 4, 0, 3 }, -1, -1)]                   // too short
    [InlineData(new byte[] { 19, 0, 0, 3, 0 }, -1, -1)]                // no width
    [InlineData(new byte[] { 19, 4, 0, 0, 0 }, -1, -1)]                // no height
    [InlineData(new byte[] { 19, 0, 1, 0, 1 }, 200, 200)]              // nonsense small
    [InlineData(new byte[] { 19, 255, 255, 255, 255 }, 65535, 65535)]  // nonsense large: the desktop's own size caps it
    [InlineData(new byte[] { 19, 5, 120, 3, 132, 9 }, 1400, 900)]
    public void Is_read_with_care(byte[] message, int width, int height)
    {
        (int, int)? expected = width < 0 ? null : (width, height);

        Assert.Equal(expected, ScreenProtocol.ParseView(message));
    }

    [Theory]
    [InlineData(new byte[] { 19, 5, 120, 3, 132 }, 0, 0, 1, 1)]                                            // an older page: the whole picture
    [InlineData(new byte[] { 19, 5, 120, 3, 132, 0, 0, 0, 0, 255, 255, 255 }, 0, 0, 1, 1)]                 // cut short
    [InlineData(new byte[] { 19, 5, 120, 3, 132, 51, 51, 0, 0, 102, 102, 255, 255 }, 0.2, 0, 0.4, 1)]
    [InlineData(new byte[] { 19, 5, 120, 3, 132, 102, 102, 0, 0, 51, 51, 255, 255 }, 0, 0, 1, 1)]          // right before left
    [InlineData(new byte[] { 19, 5, 120, 3, 132, 0, 0, 51, 51, 255, 255, 51, 51 }, 0, 0, 1, 1)]            // no height
    public void The_part_in_the_window_is_read_with_care(byte[] message, double left, double top, double right, double bottom) =>
        Assert.Equal(new ViewPart(left, top, right, bottom), ScreenProtocol.ParseViewPart(message));
}

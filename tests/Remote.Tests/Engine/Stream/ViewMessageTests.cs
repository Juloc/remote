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
}

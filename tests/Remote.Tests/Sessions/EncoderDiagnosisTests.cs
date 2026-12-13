using Remote.Integrations.Display.Video;

namespace Remote.Tests.Sessions;

/// <summary>`dotnet Remote.dll diag encoders` runs the encoder report before the web app (and its database) starts; the log at start carries the summary.</summary>
public sealed class EncoderDiagnosisTests
{
    [Theory]
    [InlineData(new[] { "diag", "encoders" }, true)]
    [InlineData(new string[0], false)]
    [InlineData(new[] { "diag" }, false)]
    [InlineData(new[] { "encoders", "diag" }, false)]
    [InlineData(new[] { "diag", "encoders", "extra" }, false)]
    [InlineData(new[] { "code", "secret" }, false)]
    public void Only_the_two_words_diag_encoders_start_the_report(string[] args, bool expected)
    {
        Assert.Equal(expected, RemoteProgram.IsEncoderDiagnosis(args));
    }

    [Fact]
    public void The_summary_for_the_log_names_the_setting_and_the_software_encoder()
    {
        var selector = new EncoderSelector([new SoftwareBackend()], new EncoderSettings(EncoderMode.Software));

        var lines = EncoderReport.Summary(selector);

        Assert.Contains("REMOTE_ENCODER=Software", lines[0]);
        Assert.Contains(lines, l => l.StartsWith("Software H.264:", StringComparison.Ordinal));
    }
}

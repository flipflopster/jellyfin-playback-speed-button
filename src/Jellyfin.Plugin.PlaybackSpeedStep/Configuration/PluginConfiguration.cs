using MediaBrowser.Model.Plugins;

namespace Jellyfin.Plugin.PlaybackSpeedStep.Configuration;

/// <summary>
/// Plugin settings, editable from Dashboard → Plugins → Playback Speed Step.
/// </summary>
public class PluginConfiguration : BasePluginConfiguration
{
    /// <summary>Gets or sets how much each button press changes the speed.</summary>
    public double StepSize { get; set; } = 0.05;

    /// <summary>Gets or sets the slowest speed the buttons will go to.</summary>
    public double MinimumRate { get; set; } = 0.25;

    /// <summary>Gets or sets the fastest speed the buttons will go to.</summary>
    public double MaximumRate { get; set; } = 4.0;

    /// <summary>Gets or sets a value indicating whether the current speed is shown between the buttons.</summary>
    public bool ShowSpeedLabel { get; set; } = true;

    /// <summary>
    /// Gets or sets where the buttons go: "TopRight" (player header, replacing SyncPlay and Cast while
    /// a video plays) or "ControlBar" (bottom control bar).
    /// </summary>
    public string ButtonPosition { get; set; } = "TopRight";

    /// <summary>
    /// Gets or sets a value indicating whether the web player (browsers, the Android app's web player)
    /// uses Signalsmith Stretch instead of the browser's own pitch correction at speeds other than 1x.
    /// </summary>
    public bool WebPlayerHighQualityAudio { get; set; } = true;
}

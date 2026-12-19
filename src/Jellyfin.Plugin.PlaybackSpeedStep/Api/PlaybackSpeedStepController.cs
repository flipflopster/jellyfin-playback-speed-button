using System;
using System.Globalization;
using System.IO;
using Jellyfin.Plugin.PlaybackSpeedStep.Configuration;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;

namespace Jellyfin.Plugin.PlaybackSpeedStep.Api;

/// <summary>
/// Serves the client script that draws the speed buttons.
/// </summary>
[ApiController]
[Route("PlaybackSpeedStep")]
public class PlaybackSpeedStepController : ControllerBase
{
    private static readonly Lazy<string> ScriptSource = new(() => LoadResource("playbackSpeedStep.js"));

    private static readonly Lazy<string> StretchSource = new(() =>
        "/* Signalsmith Stretch 1.3.2 (https://signalsmith-audio.co.uk/code/stretch/), MIT License, Geraint Luff / Signalsmith Audio Ltd. */\n"
        + LoadResource("SignalsmithStretch.js"));

    /// <summary>
    /// Gets the client script, with the current settings prepended.
    /// </summary>
    /// <returns>JavaScript.</returns>
    [HttpGet("ClientScript")]
    [AllowAnonymous]
    [ProducesResponseType(StatusCodes.Status200OK)]
    public ContentResult GetClientScript()
    {
        var config = Plugin.Instance?.Configuration ?? new PluginConfiguration();

        var step = Clamp(config.StepSize, 0.01, 1.0, 0.05);
        var min = Clamp(config.MinimumRate, 0.1, 16.0, 0.25);
        var max = Clamp(config.MaximumRate, 0.1, 16.0, 4.0);
        if (max <= min)
        {
            (min, max) = (0.25, 4.0);
        }

        var position = string.Equals(config.ButtonPosition, "ControlBar", StringComparison.OrdinalIgnoreCase) ? "bar" : "top";

        var settings = string.Format(
            CultureInfo.InvariantCulture,
            "window.__playbackSpeedStepConfig={{step:{0},min:{1},max:{2},showLabel:{3},position:'{4}',hqAudio:{5}}};\n",
            step,
            min,
            max,
            config.ShowSpeedLabel ? "true" : "false",
            position,
            config.WebPlayerHighQualityAudio ? "true" : "false");

        Response.Headers.CacheControl = "no-cache";
        return Content(settings + ScriptSource.Value, "application/javascript; charset=utf-8");
    }

    /// <summary>
    /// Gets the Signalsmith Stretch library the client script loads for high-quality web-player audio.
    /// </summary>
    /// <returns>JavaScript.</returns>
    [HttpGet("stretch.js")]
    [AllowAnonymous]
    [ProducesResponseType(StatusCodes.Status200OK)]
    public ContentResult GetStretchLibrary()
    {
        Response.Headers.CacheControl = "public, max-age=604800";
        return Content(StretchSource.Value, "application/javascript; charset=utf-8");
    }

    private static double Clamp(double value, double low, double high, double fallback)
    {
        if (double.IsNaN(value) || double.IsInfinity(value) || value <= 0)
        {
            return fallback;
        }

        return Math.Min(high, Math.Max(low, value));
    }

    private static string LoadResource(string fileName)
    {
        var assembly = typeof(PlaybackSpeedStepController).Assembly;
        var name = typeof(Plugin).Namespace + ".Web." + fileName;
        using var stream = assembly.GetManifestResourceStream(name)
            ?? throw new InvalidOperationException("Missing embedded resource " + name);
        using var reader = new StreamReader(stream);
        return reader.ReadToEnd();
    }
}

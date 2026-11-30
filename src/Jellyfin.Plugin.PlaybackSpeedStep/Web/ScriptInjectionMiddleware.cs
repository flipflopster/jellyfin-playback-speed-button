using System;
using System.IO;
using System.Text;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Logging;
using Microsoft.Net.Http.Headers;

namespace Jellyfin.Plugin.PlaybackSpeedStep.Web;

/// <summary>
/// Adds <c>&lt;script src="../PlaybackSpeedStep/ClientScript"&gt;</c> to jellyfin-web's index.html.
/// Every client that loads the server-hosted web UI (browsers, Jellyfin Desktop / Media Player,
/// Jellium, the Android app) picks the script up from there.
/// </summary>
public class ScriptInjectionMiddleware
{
    private const string Marker = "data-plugin=\"PlaybackSpeedStep\"";

    private readonly RequestDelegate _next;
    private readonly ILogger<ScriptInjectionMiddleware> _logger;

    /// <summary>
    /// Initializes a new instance of the <see cref="ScriptInjectionMiddleware"/> class.
    /// </summary>
    /// <param name="next">Next middleware.</param>
    /// <param name="logger">Logger.</param>
    public ScriptInjectionMiddleware(RequestDelegate next, ILogger<ScriptInjectionMiddleware> logger)
    {
        _next = next;
        _logger = logger;
    }

    /// <summary>
    /// Processes a request.
    /// </summary>
    /// <param name="context">HTTP context.</param>
    /// <returns>A task.</returns>
    public async Task InvokeAsync(HttpContext context)
    {
        if (!IsIndexRequest(context.Request) || Plugin.Instance is null)
        {
            await _next(context).ConfigureAwait(false);
            return;
        }

        // Ask the inner pipeline for a plain, uncompressed, full (non-304) copy we can edit.
        context.Request.Headers.Remove(HeaderNames.AcceptEncoding);
        context.Request.Headers.Remove(HeaderNames.IfNoneMatch);
        context.Request.Headers.Remove(HeaderNames.IfModifiedSince);

        var originalBody = context.Response.Body;
        using var buffer = new MemoryStream();
        context.Response.Body = buffer;
        try
        {
            await _next(context).ConfigureAwait(false);
        }
        finally
        {
            context.Response.Body = originalBody;
        }

        buffer.Position = 0;
        var contentType = context.Response.ContentType ?? string.Empty;
        if (context.Response.StatusCode == StatusCodes.Status200OK
            && contentType.StartsWith("text/html", StringComparison.OrdinalIgnoreCase))
        {
            var html = Encoding.UTF8.GetString(buffer.ToArray());
            var injected = Inject(html);
            var bytes = Encoding.UTF8.GetBytes(injected);
            context.Response.ContentLength = bytes.Length;
            context.Response.Headers.Remove(HeaderNames.ETag);
            context.Response.Headers.Remove(HeaderNames.LastModified);
            context.Response.Headers.CacheControl = "no-cache";
            await originalBody.WriteAsync(bytes).ConfigureAwait(false);
            return;
        }

        await buffer.CopyToAsync(originalBody).ConfigureAwait(false);
    }

    private static bool IsIndexRequest(HttpRequest request)
    {
        if (!HttpMethods.IsGet(request.Method))
        {
            return false;
        }

        var path = request.Path.Value;
        if (string.IsNullOrEmpty(path))
        {
            return false;
        }

        return path.EndsWith("/web/", StringComparison.OrdinalIgnoreCase)
            || path.EndsWith("/web/index.html", StringComparison.OrdinalIgnoreCase);
    }

    private string Inject(string html)
    {
        if (html.Contains(Marker, StringComparison.Ordinal))
        {
            return html;
        }

        var version = Plugin.Instance?.GetType().Assembly.GetName().Version?.ToString() ?? "1";
        var tag = $"<script {Marker} src=\"../PlaybackSpeedStep/ClientScript?v={version}\" defer></script>";

        var index = html.LastIndexOf("</body>", StringComparison.OrdinalIgnoreCase);
        if (index < 0)
        {
            _logger.LogDebug("index.html has no </body>; appending the Playback Speed Step script at the end");
            return html + tag;
        }

        return html.Insert(index, tag);
    }
}

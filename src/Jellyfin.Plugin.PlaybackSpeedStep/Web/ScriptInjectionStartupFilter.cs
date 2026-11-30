using System;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;

namespace Jellyfin.Plugin.PlaybackSpeedStep.Web;

/// <summary>
/// Puts <see cref="ScriptInjectionMiddleware"/> at the very front of Jellyfin's request pipeline,
/// so it can add a script tag to jellyfin-web's index.html as it is served. Nothing on disk is changed,
/// so this works with read-only web folders (e.g. Docker) and survives server upgrades.
/// </summary>
public class ScriptInjectionStartupFilter : IStartupFilter
{
    /// <inheritdoc />
    public Action<IApplicationBuilder> Configure(Action<IApplicationBuilder> next)
    {
        return app =>
        {
            app.UseMiddleware<ScriptInjectionMiddleware>();
            next(app);
        };
    }
}

// Compile-time reference stubs for the Jellyfin 12.0 assemblies.
//
// NuGet (and therefore the official Jellyfin.Controller / Jellyfin.Common
// packages) is not reachable from the build machine, so the plugin is compiled
// against these stubs instead. Each declaration below mirrors the exact public
// signature found in the jellyfin/jellyfin v12.0 tag, in the same assembly and
// namespace, so the IL emitted for the plugin binds to the real types at runtime.
// The stub DLLs are never shipped.

#pragma warning disable CS1591
#nullable enable

#if STUB_MODEL
namespace MediaBrowser.Model.Plugins
{
    using System.Collections.Generic;

    public class BasePluginConfiguration
    {
    }

    public class PluginPageInfo
    {
        public string Name { get; set; } = string.Empty;

        public string? DisplayName { get; set; }

        public string EmbeddedResourcePath { get; set; } = string.Empty;

        public bool EnableInMainMenu { get; set; }

        public string? MenuSection { get; set; }

        public string? MenuIcon { get; set; }
    }

    public interface IHasWebPages
    {
        IEnumerable<PluginPageInfo> GetPages();
    }
}

namespace MediaBrowser.Model.Serialization
{
    public interface IXmlSerializer
    {
    }
}
#endif

#if STUB_COMMON
namespace MediaBrowser.Common.Configuration
{
    public interface IApplicationPaths
    {
    }
}

namespace MediaBrowser.Common.Plugins
{
    using System;
    using MediaBrowser.Common.Configuration;
    using MediaBrowser.Model.Plugins;
    using MediaBrowser.Model.Serialization;

    public abstract class BasePlugin
    {
        public abstract string Name { get; }

        public virtual string Description => string.Empty;

        public virtual Guid Id { get; private set; }
    }

    public abstract class BasePlugin<TConfigurationType> : BasePlugin
        where TConfigurationType : BasePluginConfiguration
    {
        protected BasePlugin(IApplicationPaths applicationPaths, IXmlSerializer xmlSerializer)
        {
        }

        public TConfigurationType Configuration
        {
            get => throw null!;
            protected set => throw null!;
        }
    }
}
#endif

#if STUB_CONTROLLER
namespace MediaBrowser.Controller
{
    public interface IServerApplicationHost
    {
    }
}

namespace MediaBrowser.Controller.Plugins
{
    using Microsoft.Extensions.DependencyInjection;

    public interface IPluginServiceRegistrator
    {
        void RegisterServices(IServiceCollection serviceCollection, IServerApplicationHost applicationHost);
    }
}
#endif

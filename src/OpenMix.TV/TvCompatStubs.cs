using Android.Content;

namespace OpenMix.Android;

internal sealed record AutoDjNowPlaying(
    bool Enabled,
    bool Playing,
    string Title,
    string Subtitle,
    string? ArtPath,
    string? ToastNote = null);

internal interface IAutoDjMediaHost
{
    AutoDjNowPlaying GetNowPlaying();
    void TogglePlayPause();
    void NextMix();
    void SwapOne();
    string SaveCurrentMix();
    void StopAutoDj();
}

internal static class AutoDjMediaService
{
    public static void Attach(IAutoDjMediaHost? host) { }
    public static void StartOrRefresh(Context? ctx) { }
    public static void StopService(Context? ctx) { }
}

internal sealed record WidgetSnapshot(
    bool Active,
    bool AutoDjEnabled,
    bool Playing,
    string Badge,
    string Title,
    string Subtitle,
    string?[] SlotArtPaths);

internal interface IOpenMixWidgetHost
{
    WidgetSnapshot GetWidgetSnapshot();
    string? GetIdleArtworkPath(bool advance);
    void TogglePlayPause();
    void NextMix();
    void SwapOne();
    void StartAutoDjExternal();
}

internal static class OpenMixAppWidgetProvider
{
    public static void Attach(IOpenMixWidgetHost? host) { }
    public static void RefreshAll(Context? ctx, bool advanceIdleCycle = false) { }
}

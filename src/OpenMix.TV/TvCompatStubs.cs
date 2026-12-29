using Android.App;
using Android.Content;

namespace OpenMix.Android;

internal static class Resource
{
    internal static class Mipmap
    {
        public static int openmix_icon => global::OpenMix.TV.Resource.Mipmap.openmix_icon;
    }
}

internal abstract class MainActivity : Activity
{
    public bool IsInForeground => true;
    public void SetExternalAudioPaused(bool paused) { }
    public void OpenExternalUrl(string url) { }
    public (bool Ok, string Message) ShareMediaBytes(string fileName, byte[] bytes, string mime, string? caption) => (false, "Not supported on TV");
    public (bool Ok, string Message) ApplyPhoneWallpaper(byte[] bytes, string target) => (false, "Not supported on TV");
}

internal static class AutoDjTileService
{
    public static void Attach(IAutoDjMediaHost? host) { }
    public static void RequestRefresh(Context? ctx) { }
}

public sealed record AutoDjNowPlaying(
    bool Enabled,
    bool Playing,
    string Title,
    string Subtitle,
    string? ArtPath,
    string? ToastNote = null);

public interface IAutoDjMediaHost
{
    AutoDjNowPlaying GetNowPlaying();
    void TogglePlayPause();
    void SetPlaying(bool play);
    void NextMix();
    void SwapOne();
    void SaveCurrentMix();
    void StopAutoDj();
}

public static class AutoDjMediaService
{
    public static void Attach(IAutoDjMediaHost? host) { }
    public static void StartOrRefresh(Context? ctx) { }
    public static void StopService(Context? ctx) { }
}

public sealed record WidgetSlotArt(string Path, int ColorArgb);

public sealed record WidgetSnapshot(
    bool Live,
    bool AutoDjOn,
    bool Playing,
    string Badge,
    string Title,
    string Subtitle,
    WidgetSlotArt[] Slots);

public interface IOpenMixWidgetHost
{
    WidgetSnapshot GetWidgetSnapshot();
    void WidgetToggleAutoDj();
    void WidgetTogglePlayPause();
    void WidgetNextMix();
    void WidgetDropMix();
}

public static class OpenMixAppWidgetProvider
{
    public static void Attach(IOpenMixWidgetHost? host) { }
    public static void RefreshAll(Context? ctx, bool advanceIdleCycle = false) { }
}

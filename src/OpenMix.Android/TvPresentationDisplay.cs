#pragma warning disable CA1416
#pragma warning disable CA1422
using Android.App;
using Android.Content;
using Android.Graphics;
using Android.OS;
using Android.Views;
using Android.Webkit;

namespace OpenMix.Android;

/// <summary>
/// Secondary-display Android Presentation for USB-C -> HDMI TV "Party Kiosk" Dual-Screen mode:
/// projects a dedicated 4K Visualizer + Active Cards + Live Lyrics stage onto the connected TV/monitor
/// while the phone screen acts as the DJ control deck!
/// </summary>
internal sealed class TvPresentationDisplay : Presentation
{
    private readonly string _stageUrl;
    private WebView? _webView;

    public TvPresentationDisplay(Context outerContext, Display display, string stageUrl)
        : base(outerContext, display)
    {
        _stageUrl = stageUrl;
    }

    protected override void OnCreate(Bundle? savedInstanceState)
    {
        base.OnCreate(savedInstanceState);
        RequestWindowFeature((int)WindowFeatures.NoTitle);
        Window?.AddFlags(WindowManagerFlags.KeepScreenOn | WindowManagerFlags.Fullscreen);

        _webView = new WebView(Context);
        _webView.SetBackgroundColor(Color.Black);
        var s = _webView.Settings;
        s.JavaScriptEnabled = true;
        s.DomStorageEnabled = true;
        s.MediaPlaybackRequiresUserGesture = false;
        s.LoadWithOverviewMode = true;
        s.UseWideViewPort = true;
        _webView.SetWebViewClient(new WebViewClient());
        SetContentView(_webView);
        _webView.LoadUrl(_stageUrl);
    }

    public override void Dismiss()
    {
        try
        {
            _webView?.LoadUrl("about:blank");
            _webView?.Destroy();
            _webView = null;
        }
        catch { }
        base.Dismiss();
    }
}

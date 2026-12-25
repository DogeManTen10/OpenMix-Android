using System.Runtime.InteropServices;
using System.Text;
using Android.App;
using Android.Runtime;
using Android.Util;

namespace OpenMix.Android;

/// <summary>
/// Direct on-device Android Discord Rich Presence via the official Discord Social SDK (v1.11+).
/// Communicates locally with the signed-in Discord Android app over Discord's official
/// unauthenticated RPC transport (IDiscordRpcService) — no PC, no OAuth login, no user tokens.
/// </summary>
public sealed class DiscordSocialAndroidRpc : IDisposable
{
    public const string DefaultApplicationId = "1585841639275102230";
    public const string OpenMixIconUrl = "https://raw.githubusercontent.com/DogeManTen10/OpenMix-Android/main/docs/assets/icon-default.png";
    private const string Tag = "OpenMixDiscordSdk";
    private const string Lib = "discord_partner_sdk";

    private static Activity? _activity;
    private static bool _javaInited;

    private readonly object _lock = new();
    private DiscordClient _client;
    private bool _sdkLoaded;
    private bool _initialized;
    private bool _enabled = true;
    private ulong _appId = ulong.Parse(DefaultApplicationId);
    private bool _connected;
    private string _status = "Initializing Discord Social SDK…";
    private string _lastDetails = "";
    private string _lastState = "";
    private string _lastHash = "";
    private readonly ulong _startUnix = (ulong)DateTimeOffset.UtcNow.ToUnixTimeSeconds();
    private CancellationTokenSource? _pumpCts;
    private bool _disposed;

    // Keep callback delegates rooted so GC never collects them while native SDK holds pointers
    private readonly UpdateRichPresenceCb _presenceCb;
    private readonly LogCb _logCb;

    public bool Enabled { get { lock (_lock) return _enabled; } }
    public bool Connected { get { lock (_lock) return _connected; } }
    public string ClientId { get { lock (_lock) return _appId.ToString(); } }
    public string Status { get { lock (_lock) return _status; } }

    public static void SetActivity(Activity activity)
    {
        _activity = activity;
        TryInitJavaBridge(activity);
    }

    private static bool TryInitJavaBridge(Activity? activity)
    {
        if (_javaInited) return true;
        if (activity == null) return false;
        try
        {
            IntPtr cls = JNIEnv.FindClass("com/discord/socialsdk/DiscordSocialSdkInit");
            if (cls == IntPtr.Zero) return false;
            IntPtr mid = JNIEnv.GetStaticMethodID(cls, "setEngineActivity", "(Landroid/app/Activity;)V");
            if (mid == IntPtr.Zero) return false;
            JNIEnv.CallStaticVoidMethod(cls, mid, new JValue(activity));
            _javaInited = true;
            Log.Info(Tag, "DiscordSocialSdkInit.setEngineActivity succeeded!");
            return true;
        }
        catch (Exception ex)
        {
            Log.Warn(Tag, $"DiscordSocialSdkInit bridge skipped: {ex.Message}");
            return false;
        }
    }

    public DiscordSocialAndroidRpc()
    {
        _presenceCb = OnPresenceResult;
        _logCb = OnSdkLog;
    }

    public void Configure(bool enabled, string? clientId)
    {
        lock (_lock)
        {
            _enabled = enabled;
            if (!string.IsNullOrWhiteSpace(clientId) && ulong.TryParse(clientId.Trim(), out ulong parsed) && parsed > 0)
            {
                if (parsed != _appId)
                {
                    _appId = parsed;
                    if (_initialized && _client.Opaque != IntPtr.Zero)
                    {
                        try { Discord_Client_SetApplicationId(ref _client, _appId); } catch { }
                    }
                    _lastHash = "";
                }
            }
            if (!_enabled)
            {
                _connected = false;
                _status = "Disabled";
                _lastHash = "";
                if (_initialized && _client.Opaque != IntPtr.Zero)
                {
                    try { Discord_Client_ClearRichPresence(ref _client); } catch { }
                }
                return;
            }
            EnsureInitializedLocked();
        }
    }

    private bool EnsureInitializedLocked()
    {
        if (_initialized) return true;
        if (!TryInitJavaBridge(_activity))
        {
            _status = "Discord Social SDK library not bundled";
            return false;
        }
        try
        {
            Discord_SetFreeThreaded();
            var opts = new DiscordClientCreateOptions();
            Discord_ClientCreateOptions_Init(ref opts);
            try
            {
                // Keep OpenMix's Bluetooth audio & media focus completely untouched by Discord voice!
                Discord_ClientCreateOptions_SetExperimentalAndroidPreventCommsForBluetooth(ref opts, true);
                Discord_Client_InitWithOptions(ref _client, ref opts);
            }
            finally
            {
                Discord_ClientCreateOptions_Drop(ref opts);
            }
            Discord_Client_SetApplicationId(ref _client, _appId);
            Discord_Client_AddLogCallback(ref _client, _logCb, IntPtr.Zero, IntPtr.Zero, DiscordLoggingSeverity.Info);
            _sdkLoaded = true;
            _initialized = true;
            _status = "Connecting to Discord app on device…";
            StartCallbackPumpLocked();
            Log.Info(Tag, $"Discord Social SDK Client initialized (AppId={_appId})");
            return true;
        }
        catch (DllNotFoundException)
        {
            _status = "Discord Social SDK .so not bundled";
            Log.Warn(Tag, _status);
            return false;
        }
        catch (Exception ex)
        {
            _status = "SDK init error: " + ex.Message;
            Log.Error(Tag, $"Discord Social SDK init failed: {ex}");
            return false;
        }
    }

    private void StartCallbackPumpLocked()
    {
        if (_pumpCts != null) return;
        _pumpCts = new CancellationTokenSource();
        var ct = _pumpCts.Token;
        _ = Task.Run(async () =>
        {
            while (!ct.IsCancellationRequested)
            {
                try { Discord_RunCallbacks(); } catch { }
                try { await Task.Delay(150, ct); } catch { break; }
            }
        }, ct);
    }

    public void UpdatePresence(string details, string state, string? largeImageUrl = null, string? largeText = null)
    {
        lock (_lock)
        {
            if (_disposed) return;
            _lastDetails = details;
            _lastState = state;
            if (!_enabled) return;
            if (!EnsureInitializedLocked()) return;

            string img = string.IsNullOrWhiteSpace(largeImageUrl) ? OpenMixIconUrl : largeImageUrl.Trim();
            string imgTxt = string.IsNullOrWhiteSpace(largeText) ? "OpenMix Mobile · DropMix Tabletop" : largeText.Trim();
            string hash = $"{_appId}|{details}|{state}|{img}|{imgTxt}";
            if (hash == _lastHash && _connected) return;
            _lastHash = hash;

            var act = new DiscordActivity();
            var assets = new DiscordActivityAssets();
            var ts = new DiscordActivityTimestamps();
            var allocs = new List<IntPtr>();
            try
            {
                Discord_Activity_Init(ref act);
                // SetName takes Discord_String BY VALUE; SetApplicationId takes uint64_t*
                var sName = AllocUtf8("OpenMix", allocs);
                Discord_Activity_SetName(ref act, sName);
                ulong aid = _appId;
                Discord_Activity_SetApplicationId(ref act, ref aid);
                Discord_Activity_SetType(ref act, DiscordActivityTypes.Playing);
                Discord_Activity_SetSupportedPlatforms(ref act,
                    DiscordActivityGamePlatforms.Desktop | DiscordActivityGamePlatforms.IOS | DiscordActivityGamePlatforms.Android);

                var sDetails = AllocUtf8(string.IsNullOrWhiteSpace(details) ? "Mixing on OpenMix" : details, allocs);
                Discord_Activity_SetDetails(ref act, ref sDetails);

                var sState = AllocUtf8(string.IsNullOrWhiteSpace(state) ? "OpenMix Mobile" : state, allocs);
                Discord_Activity_SetState(ref act, ref sState);

                Discord_ActivityAssets_Init(ref assets);
                var sImg = AllocUtf8(img, allocs);
                var sTxt = AllocUtf8(imgTxt, allocs);
                Discord_ActivityAssets_SetLargeImage(ref assets, ref sImg);
                Discord_ActivityAssets_SetLargeText(ref assets, ref sTxt);
                if (!string.Equals(img, OpenMixIconUrl, StringComparison.Ordinal))
                {
                    var sSmImg = AllocUtf8(OpenMixIconUrl, allocs);
                    var sSmTxt = AllocUtf8("OpenMix", allocs);
                    Discord_ActivityAssets_SetSmallImage(ref assets, ref sSmImg);
                    Discord_ActivityAssets_SetSmallText(ref assets, ref sSmTxt);
                }
                Discord_Activity_SetAssets(ref act, ref assets);

                Discord_ActivityTimestamps_Init(ref ts);
                Discord_ActivityTimestamps_SetStart(ref ts, _startUnix);
                Discord_Activity_SetTimestamps(ref act, ref ts);

                Discord_Client_UpdateRichPresence(ref _client, ref act, _presenceCb, IntPtr.Zero, IntPtr.Zero);
            }
            catch (Exception ex)
            {
                _connected = false;
                _status = "Update failed: " + ex.Message;
                Log.Warn(Tag, $"UpdateRichPresence failed: {ex.Message}");
            }
            finally
            {
                try { if (ts.Opaque != IntPtr.Zero) Discord_ActivityTimestamps_Drop(ref ts); } catch { }
                try { if (assets.Opaque != IntPtr.Zero) Discord_ActivityAssets_Drop(ref assets); } catch { }
                try { if (act.Opaque != IntPtr.Zero) Discord_Activity_Drop(ref act); } catch { }
                foreach (var ptr in allocs) Marshal.FreeHGlobal(ptr);
            }
        }
    }

    private void OnPresenceResult(IntPtr resultPtr, IntPtr userData)
    {
        try
        {
            if (resultPtr == IntPtr.Zero) return;
            var res = Marshal.PtrToStructure<DiscordClientResult>(resultPtr);
            bool ok = Discord_ClientResult_Successful(ref res);
            string msg = "";
            if (!ok)
            {
                Discord_ClientResult_ToString(ref res, out var str);
                msg = ReadAndFreeDiscordString(str);
            }
            lock (_lock)
            {
                if (ok)
                {
                    _connected = true;
                    _status = "Connected directly to Discord Android app!";
                    Log.Info(Tag, "Rich Presence updated directly on Discord Android!");
                }
                else
                {
                    _connected = false;
                    _lastHash = "";
                    _status = string.IsNullOrWhiteSpace(msg) ? "Waiting for Discord Android app…" : msg;
                    Log.Warn(Tag, $"Rich Presence callback error: {_status}");
                }
            }
        }
        catch (Exception ex)
        {
            Log.Warn(Tag, $"OnPresenceResult exception: {ex.Message}");
        }
    }

    private void OnSdkLog(DiscordString message, DiscordLoggingSeverity severity, IntPtr userData)
    {
        try
        {
            if (message.Ptr == IntPtr.Zero || message.Size == 0) return;
            int len = (int)Math.Min((ulong)message.Size, 512UL);
            byte[] buf = new byte[len];
            Marshal.Copy(message.Ptr, buf, 0, len);
            string txt = Encoding.UTF8.GetString(buf).Trim();
            if (severity >= DiscordLoggingSeverity.Warning) Log.Warn(Tag, $"[SDK] {txt}");
            else Log.Debug(Tag, $"[SDK] {txt}");
        }
        catch { }
    }

    private static DiscordString AllocUtf8(string s, List<IntPtr> allocs)
    {
        byte[] bytes = Encoding.UTF8.GetBytes(s);
        IntPtr ptr = Marshal.AllocHGlobal(bytes.Length + 1);
        Marshal.Copy(bytes, 0, ptr, bytes.Length);
        Marshal.WriteByte(ptr, bytes.Length, 0);
        allocs.Add(ptr);
        return new DiscordString { Ptr = ptr, Size = (nuint)bytes.Length };
    }

    private static string ReadAndFreeDiscordString(DiscordString ds)
    {
        if (ds.Ptr == IntPtr.Zero || ds.Size == 0) return "";
        try
        {
            int len = (int)Math.Min((ulong)ds.Size, 1024UL);
            byte[] buf = new byte[len];
            Marshal.Copy(ds.Ptr, buf, 0, len);
            return Encoding.UTF8.GetString(buf).Trim();
        }
        finally
        {
            try { Discord_Free(ds.Ptr); } catch { }
        }
    }

    public object GetStatus()
    {
        lock (_lock)
        {
            return new
            {
                enabled = _enabled,
                connected = _connected,
                sdkLoaded = _sdkLoaded,
                clientId = _appId.ToString(),
                status = _status,
                details = _lastDetails,
                state = _lastState,
            };
        }
    }

    public void Dispose()
    {
        lock (_lock)
        {
            if (_disposed) return;
            _disposed = true;
            _pumpCts?.Cancel();
            if (_initialized && _client.Opaque != IntPtr.Zero)
            {
                try { Discord_Client_ClearRichPresence(ref _client); } catch { }
                try { Discord_RunCallbacks(); } catch { }
                try { Discord_Client_Drop(ref _client); } catch { }
                _client.Opaque = IntPtr.Zero;
            }
            _initialized = false;
            _connected = false;
        }
    }

    // ---- Native C ABI (cdiscord.h from Discord Social SDK v1.11) ----

    [StructLayout(LayoutKind.Sequential)]
    private struct DiscordString { public IntPtr Ptr; public nuint Size; }

    [StructLayout(LayoutKind.Sequential)]
    private struct DiscordClient { public IntPtr Opaque; }

    [StructLayout(LayoutKind.Sequential)]
    private struct DiscordClientCreateOptions { public IntPtr Opaque; }

    [StructLayout(LayoutKind.Sequential)]
    private struct DiscordActivity { public IntPtr Opaque; }

    [StructLayout(LayoutKind.Sequential)]
    private struct DiscordActivityAssets { public IntPtr Opaque; }

    [StructLayout(LayoutKind.Sequential)]
    private struct DiscordActivityTimestamps { public IntPtr Opaque; }

    [StructLayout(LayoutKind.Sequential)]
    private struct DiscordClientResult { public IntPtr Opaque; }

    private enum DiscordActivityTypes : int { Playing = 0 }

    [Flags]
    private enum DiscordActivityGamePlatforms : int
    {
        Desktop = 1,
        IOS = 8,
        Android = 16,
    }

    private enum DiscordLoggingSeverity : int { Verbose = 1, Info = 2, Warning = 3, Error = 4, None = 5 }

    [UnmanagedFunctionPointer(CallingConvention.Cdecl)]
    private delegate void UpdateRichPresenceCb(IntPtr result, IntPtr userData);

    [UnmanagedFunctionPointer(CallingConvention.Cdecl)]
    private delegate void LogCb(DiscordString message, DiscordLoggingSeverity severity, IntPtr userData);

    [DllImport(Lib, CallingConvention = CallingConvention.Cdecl)]
    private static extern void Discord_Free(IntPtr ptr);

    [DllImport(Lib, CallingConvention = CallingConvention.Cdecl)]
    private static extern void Discord_SetFreeThreaded();

    [DllImport(Lib, CallingConvention = CallingConvention.Cdecl)]
    private static extern void Discord_RunCallbacks();

    [DllImport(Lib, CallingConvention = CallingConvention.Cdecl)]
    private static extern void Discord_ClientCreateOptions_Init(ref DiscordClientCreateOptions self);

    [DllImport(Lib, CallingConvention = CallingConvention.Cdecl)]
    private static extern void Discord_ClientCreateOptions_Drop(ref DiscordClientCreateOptions self);

    [DllImport(Lib, CallingConvention = CallingConvention.Cdecl)]
    private static extern void Discord_ClientCreateOptions_SetExperimentalAndroidPreventCommsForBluetooth(ref DiscordClientCreateOptions self, [MarshalAs(UnmanagedType.I1)] bool value);

    [DllImport(Lib, CallingConvention = CallingConvention.Cdecl)]
    private static extern void Discord_Client_InitWithOptions(ref DiscordClient self, ref DiscordClientCreateOptions options);

    [DllImport(Lib, CallingConvention = CallingConvention.Cdecl)]
    private static extern void Discord_Client_Drop(ref DiscordClient self);

    [DllImport(Lib, CallingConvention = CallingConvention.Cdecl)]
    private static extern void Discord_Client_SetApplicationId(ref DiscordClient self, ulong applicationId);

    [DllImport(Lib, CallingConvention = CallingConvention.Cdecl)]
    private static extern void Discord_Client_AddLogCallback(ref DiscordClient self, LogCb callback, IntPtr freeFn, IntPtr userData, DiscordLoggingSeverity minSeverity);

    [DllImport(Lib, CallingConvention = CallingConvention.Cdecl)]
    private static extern void Discord_Client_ClearRichPresence(ref DiscordClient self);

    [DllImport(Lib, CallingConvention = CallingConvention.Cdecl)]
    private static extern void Discord_Client_UpdateRichPresence(ref DiscordClient self, ref DiscordActivity activity, UpdateRichPresenceCb cb, IntPtr freeFn, IntPtr userData);

    [DllImport(Lib, CallingConvention = CallingConvention.Cdecl)]
    private static extern void Discord_Activity_Init(ref DiscordActivity self);

    [DllImport(Lib, CallingConvention = CallingConvention.Cdecl)]
    private static extern void Discord_Activity_Drop(ref DiscordActivity self);

    [DllImport(Lib, CallingConvention = CallingConvention.Cdecl)]
    private static extern void Discord_Activity_SetName(ref DiscordActivity self, DiscordString value);

    [DllImport(Lib, CallingConvention = CallingConvention.Cdecl)]
    private static extern void Discord_Activity_SetApplicationId(ref DiscordActivity self, ref ulong value);

    [DllImport(Lib, CallingConvention = CallingConvention.Cdecl)]
    private static extern void Discord_Activity_SetType(ref DiscordActivity self, DiscordActivityTypes value);

    [DllImport(Lib, CallingConvention = CallingConvention.Cdecl)]
    private static extern void Discord_Activity_SetState(ref DiscordActivity self, ref DiscordString value);

    [DllImport(Lib, CallingConvention = CallingConvention.Cdecl)]
    private static extern void Discord_Activity_SetDetails(ref DiscordActivity self, ref DiscordString value);

    [DllImport(Lib, CallingConvention = CallingConvention.Cdecl)]
    private static extern void Discord_Activity_SetAssets(ref DiscordActivity self, ref DiscordActivityAssets value);

    [DllImport(Lib, CallingConvention = CallingConvention.Cdecl)]
    private static extern void Discord_Activity_SetTimestamps(ref DiscordActivity self, ref DiscordActivityTimestamps value);

    [DllImport(Lib, CallingConvention = CallingConvention.Cdecl)]
    private static extern void Discord_Activity_SetSupportedPlatforms(ref DiscordActivity self, DiscordActivityGamePlatforms value);

    [DllImport(Lib, CallingConvention = CallingConvention.Cdecl)]
    private static extern void Discord_ActivityAssets_Init(ref DiscordActivityAssets self);

    [DllImport(Lib, CallingConvention = CallingConvention.Cdecl)]
    private static extern void Discord_ActivityAssets_Drop(ref DiscordActivityAssets self);

    [DllImport(Lib, CallingConvention = CallingConvention.Cdecl)]
    private static extern void Discord_ActivityAssets_SetLargeImage(ref DiscordActivityAssets self, ref DiscordString value);

    [DllImport(Lib, CallingConvention = CallingConvention.Cdecl)]
    private static extern void Discord_ActivityAssets_SetLargeText(ref DiscordActivityAssets self, ref DiscordString value);

    [DllImport(Lib, CallingConvention = CallingConvention.Cdecl)]
    private static extern void Discord_ActivityAssets_SetSmallImage(ref DiscordActivityAssets self, ref DiscordString value);

    [DllImport(Lib, CallingConvention = CallingConvention.Cdecl)]
    private static extern void Discord_ActivityAssets_SetSmallText(ref DiscordActivityAssets self, ref DiscordString value);

    [DllImport(Lib, CallingConvention = CallingConvention.Cdecl)]
    private static extern void Discord_ActivityTimestamps_Init(ref DiscordActivityTimestamps self);

    [DllImport(Lib, CallingConvention = CallingConvention.Cdecl)]
    private static extern void Discord_ActivityTimestamps_Drop(ref DiscordActivityTimestamps self);

    [DllImport(Lib, CallingConvention = CallingConvention.Cdecl)]
    private static extern void Discord_ActivityTimestamps_SetStart(ref DiscordActivityTimestamps self, ulong value);

    [DllImport(Lib, CallingConvention = CallingConvention.Cdecl)]
    [return: MarshalAs(UnmanagedType.I1)]
    private static extern bool Discord_ClientResult_Successful(ref DiscordClientResult self);

    [DllImport(Lib, CallingConvention = CallingConvention.Cdecl)]
    private static extern void Discord_ClientResult_ToString(ref DiscordClientResult self, out DiscordString returnValue);
}

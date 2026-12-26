using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Android.App;
using Android.Content;
using Android.Runtime;
using Android.Util;

namespace OpenMix.Android;

/// <summary>
/// Standalone Android Discord Rich Presence via the official Discord Social SDK (v1.11+).
/// Supports BOTH:
///  1. Official Discord OAuth2 PKCE Cloud Session (UpdateToken + Connect) — works 100% standalone
///     on Android with NO Discord open on PC and NO Discord app needed in the foreground (even
///     while Auto-DJ runs with the screen off!). Auto-refreshes tokens forever.
///  2. Unauthenticated local Discord Android app IPC fallback when not signed in.
/// </summary>
public sealed class DiscordSocialAndroidRpc : IDisposable
{
    public const string DefaultApplicationId = "1585841639275102230";
    public const string OpenMixIconUrl = "https://raw.githubusercontent.com/DogeManTen10/OpenMix-Android/main/docs/assets/icon-default.png";
    public const string OAuthRedirectUri = "http://127.0.0.1:5050/api/discord/oauth/callback";
    public const string OAuthScopes = "openid sdk.social_layer_presence";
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
    private bool _cloudSignedIn;
    private bool _cloudReady;
    private string _status = "Initializing Discord Social SDK…";
    private string _lastDetails = "";
    private string _lastState = "";
    private string _lastImgUrl = "";
    private string _lastImgTxt = "";
    private string _lastHash = "";
    private long _lastPushUnixMs;
    private readonly ulong _startUnix = (ulong)DateTimeOffset.UtcNow.ToUnixTimeSeconds();
    private CancellationTokenSource? _pumpCts;
    private bool _disposed;

    // OAuth2 PKCE + token persistence
    private string? _tokenStorePath;
    private string _redirectUri = OAuthRedirectUri;
    private string _pendingRedirectUri = OAuthRedirectUri;
    private string _pendingVerifier = "";
    private string _pendingState = "";
    private string _accessToken = "";
    private string _refreshToken = "";
    private long _expiresAtUnix;
    private bool _authInFlight;

    // Keep callback delegates rooted so GC never collects them while native SDK holds pointers
    private readonly UpdateRichPresenceCb _presenceCb;
    private readonly LogCb _logCb;
    private readonly TokenExchangeCb _tokenCb;
    private readonly UpdateTokenCb _updateTokenCb;
    private readonly OnStatusChangedCb _statusCb;

    public bool Enabled { get { lock (_lock) return _enabled; } }
    public bool Connected { get { lock (_lock) return _connected || _cloudReady; } }
    public bool CloudSignedIn { get { lock (_lock) return _cloudSignedIn; } }
    public bool CloudReady { get { lock (_lock) return _cloudReady; } }
    public string ClientId { get { lock (_lock) return _appId.ToString(); } }
    public string RedirectUri { get { lock (_lock) return _redirectUri; } }
    public string Status { get { lock (_lock) return _status; } }

    public static void SetActivity(Activity activity)
    {
        _activity = activity;
        TryInitJavaBridge(activity);
    }

    public void SetTokenStorePath(string path)
    {
        lock (_lock)
        {
            _tokenStorePath = path;
        }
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
        _tokenCb = OnTokenExchange;
        _updateTokenCb = OnUpdateTokenResult;
        _statusCb = OnClientStatusChanged;
    }

    public void Configure(bool enabled, string? clientId, string? redirectUri = null)
    {
        bool shouldTryCloud = false;
        lock (_lock)
        {
            _enabled = enabled;
            if (!string.IsNullOrWhiteSpace(redirectUri))
                _redirectUri = redirectUri.Trim();
            else if (redirectUri != null)
                _redirectUri = OAuthRedirectUri;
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
                _cloudReady = false;
                _status = "Disabled";
                _lastHash = "";
                if (_initialized && _client.Opaque != IntPtr.Zero)
                {
                    try { Discord_Client_ClearRichPresence(ref _client); } catch { }
                    try { Discord_Client_Disconnect(ref _client); } catch { }
                }
                return;
            }
            if (EnsureInitializedLocked())
            {
                LoadSavedTokensLocked();
                shouldTryCloud = _cloudSignedIn && !_cloudReady && !_authInFlight;
            }
        }
        if (shouldTryCloud)
            TryConnectSavedTokens();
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
            Discord_Client_SetStatusChangedCallback(ref _client, _statusCb, IntPtr.Zero, IntPtr.Zero);
            _sdkLoaded = true;
            _initialized = true;
            _status = "Ready (Sign in with Discord for PC-free RPC, or use Discord Android app)";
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

    // ---- Official OAuth2 PKCE Cloud Sign-In (Works 100% Standalone Without PC!) ----

    public (bool Ok, string AuthUrl, string RedirectUsed, string Error) StartOAuthLogin(Context? ctx, string? overrideRedirectUri = null)
    {
        lock (_lock)
        {
            _enabled = true;
            if (!string.IsNullOrWhiteSpace(overrideRedirectUri))
                _redirectUri = overrideRedirectUri.Trim();
            if (!EnsureInitializedLocked())
                return (false, "", _redirectUri, _status);

            byte[] vBytes = RandomNumberGenerator.GetBytes(32);
            _pendingVerifier = Base64Url(vBytes);
            byte[] chalHash = SHA256.HashData(Encoding.ASCII.GetBytes(_pendingVerifier));
            string challenge = Base64Url(chalHash);
            _pendingState = Base64Url(RandomNumberGenerator.GetBytes(16));
            _pendingRedirectUri = string.IsNullOrWhiteSpace(_redirectUri) ? OAuthRedirectUri : _redirectUri;

            string scopes = GetDefaultPresenceScopesSafe();
            string authUrl = "https://discord.com/oauth2/authorize"
                + $"?client_id={_appId}"
                + "&response_type=code"
                + $"&redirect_uri={Uri.EscapeDataString(_pendingRedirectUri)}"
                + $"&scope={Uri.EscapeDataString(scopes)}"
                + $"&state={Uri.EscapeDataString(_pendingState)}"
                + $"&code_challenge={Uri.EscapeDataString(challenge)}"
                + "&code_challenge_method=S256"
                + "&prompt=consent";

            _status = "Waiting for Discord sign-in approval…";
            try
            {
                var launchCtx = ctx ?? _activity;
                if (launchCtx != null)
                {
                    var intent = new Intent(Intent.ActionView, global::Android.Net.Uri.Parse(authUrl));
                    intent.AddFlags(ActivityFlags.NewTask);
                    launchCtx.StartActivity(intent);
                }
            }
            catch (Exception ex)
            {
                Log.Warn(Tag, $"Could not launch browser for Discord OAuth: {ex.Message}");
                return (false, authUrl, _pendingRedirectUri, "Could not open browser: " + ex.Message);
            }
            return (true, authUrl, _pendingRedirectUri, "");
        }
    }

    public (bool Ok, string Message) CompleteOAuthCallback(string code, string? state)
    {
        lock (_lock)
        {
            if (string.IsNullOrWhiteSpace(code))
                return (false, "Missing authorization code from Discord.");
            if (!string.IsNullOrEmpty(_pendingState) && !string.IsNullOrEmpty(state) && !string.Equals(_pendingState, state, StringComparison.Ordinal))
                return (false, "OAuth state mismatch — please tap Sign In again.");
            if (string.IsNullOrWhiteSpace(_pendingVerifier))
                return (false, "No active sign-in session — tap Sign In with Discord in OpenMix first.");
            if (!EnsureInitializedLocked())
                return (false, _status);

            _authInFlight = true;
            _status = "Exchanging Discord token…";
            var allocs = new List<IntPtr>();
            try
            {
                var sCode = AllocUtf8(code.Trim(), allocs);
                var sVer = AllocUtf8(_pendingVerifier, allocs);
                var sRedir = AllocUtf8(string.IsNullOrWhiteSpace(_pendingRedirectUri) ? OAuthRedirectUri : _pendingRedirectUri, allocs);
                Discord_Client_GetToken(ref _client, _appId, sCode, sVer, sRedir, _tokenCb, IntPtr.Zero, IntPtr.Zero);
                _pendingVerifier = "";
                _pendingState = "";
                return (true, "Signing into Discord Cloud…");
            }
            catch (Exception ex)
            {
                _authInFlight = false;
                _status = "Token exchange failed: " + ex.Message;
                return (false, _status);
            }
            finally
            {
                foreach (var ptr in allocs) Marshal.FreeHGlobal(ptr);
            }
        }
    }

    public void SignOut()
    {
        lock (_lock)
        {
            _cloudSignedIn = false;
            _cloudReady = false;
            _connected = false;
            _accessToken = "";
            _refreshToken = "";
            _expiresAtUnix = 0;
            _lastHash = "";
            _status = "Signed out of Discord Cloud";
            try { if (!string.IsNullOrEmpty(_tokenStorePath) && File.Exists(_tokenStorePath)) File.Delete(_tokenStorePath); } catch { }
            if (_initialized && _client.Opaque != IntPtr.Zero)
            {
                try { Discord_Client_ClearRichPresence(ref _client); } catch { }
                try { Discord_Client_Disconnect(ref _client); } catch { }
            }
        }
    }

    private void TryConnectSavedTokens()
    {
        string access, refresh;
        long exp;
        ulong appId;
        lock (_lock)
        {
            if (!_enabled || !_initialized || !_cloudSignedIn || _authInFlight) return;
            access = _accessToken;
            refresh = _refreshToken;
            exp = _expiresAtUnix;
            appId = _appId;
            _authInFlight = true;
        }

        long now = DateTimeOffset.UtcNow.ToUnixTimeSeconds();
        // Refresh if token expires within 12 hours (or is missing)
        if (!string.IsNullOrWhiteSpace(refresh) && (string.IsNullOrWhiteSpace(access) || exp - now < 43200))
        {
            lock (_lock)
            {
                _status = "Refreshing Discord Cloud token…";
                var allocs = new List<IntPtr>();
                try
                {
                    var sRef = AllocUtf8(refresh, allocs);
                    Discord_Client_RefreshToken(ref _client, appId, sRef, _tokenCb, IntPtr.Zero, IntPtr.Zero);
                }
                catch (Exception ex)
                {
                    _authInFlight = false;
                    _status = "Refresh failed: " + ex.Message;
                }
                finally { foreach (var ptr in allocs) Marshal.FreeHGlobal(ptr); }
            }
            return;
        }

        if (!string.IsNullOrWhiteSpace(access))
            ApplyAccessTokenAndConnect(access);
        else
            lock (_lock) _authInFlight = false;
    }

    private void ApplyAccessTokenAndConnect(string accessToken)
    {
        lock (_lock)
        {
            if (!_initialized || _client.Opaque == IntPtr.Zero) { _authInFlight = false; return; }
            _status = "Connecting to Discord Cloud…";
            var allocs = new List<IntPtr>();
            try
            {
                var sTok = AllocUtf8(accessToken, allocs);
                Discord_Client_UpdateToken(ref _client, DiscordAuthorizationTokenType.Bearer, sTok, _updateTokenCb, IntPtr.Zero, IntPtr.Zero);
            }
            catch (Exception ex)
            {
                _authInFlight = false;
                _status = "UpdateToken failed: " + ex.Message;
            }
            finally { foreach (var ptr in allocs) Marshal.FreeHGlobal(ptr); }
        }
    }

    private void OnTokenExchange(IntPtr resultPtr, DiscordString accessTok, DiscordString refreshTok, DiscordAuthorizationTokenType tokenType, int expiresIn, DiscordString scopes, IntPtr userData)
    {
        try
        {
            bool ok = false;
            string err = "";
            if (resultPtr != IntPtr.Zero)
            {
                var res = Marshal.PtrToStructure<DiscordClientResult>(resultPtr);
                ok = Discord_ClientResult_Successful(ref res);
                if (!ok)
                {
                    Discord_ClientResult_ToString(ref res, out var s);
                    err = ReadAndFreeDiscordString(s);
                }
            }
            if (!ok)
            {
                lock (_lock)
                {
                    _authInFlight = false;
                    _cloudReady = false;
                    _status = string.IsNullOrWhiteSpace(err) ? "Discord sign-in failed (check Public Client & Redirect URI)" : $"Sign-in error: {err}";
                    Log.Warn(Tag, _status);
                }
                return;
            }

            string acc = ReadDiscordStringNonOwning(accessTok);
            string refTok = ReadDiscordStringNonOwning(refreshTok);
            long expAt = DateTimeOffset.UtcNow.ToUnixTimeSeconds() + Math.Max(3600, expiresIn);
            lock (_lock)
            {
                _accessToken = acc;
                if (!string.IsNullOrWhiteSpace(refTok)) _refreshToken = refTok;
                _expiresAtUnix = expAt;
                _cloudSignedIn = !string.IsNullOrWhiteSpace(_accessToken);
                SaveTokensLocked();
            }
            Log.Info(Tag, $"Discord OAuth2 token obtained (expiresIn={expiresIn}s), connecting to Discord Cloud…");
            _ = Task.Run(() => ApplyAccessTokenAndConnect(acc));
        }
        catch (Exception ex)
        {
            lock (_lock) { _authInFlight = false; _status = "Token callback error: " + ex.Message; }
            Log.Warn(Tag, $"OnTokenExchange exception: {ex.Message}");
        }
    }

    private void OnUpdateTokenResult(IntPtr resultPtr, IntPtr userData)
    {
        try
        {
            bool ok = false;
            string err = "";
            if (resultPtr != IntPtr.Zero)
            {
                var res = Marshal.PtrToStructure<DiscordClientResult>(resultPtr);
                ok = Discord_ClientResult_Successful(ref res);
                if (!ok)
                {
                    Discord_ClientResult_ToString(ref res, out var s);
                    err = ReadAndFreeDiscordString(s);
                }
            }
            if (!ok)
            {
                lock (_lock)
                {
                    _authInFlight = false;
                    _status = string.IsNullOrWhiteSpace(err) ? "Discord token rejected" : err;
                }
                return;
            }
            _ = Task.Run(() =>
            {
                lock (_lock)
                {
                    _authInFlight = false;
                    if (_initialized && _client.Opaque != IntPtr.Zero && _enabled)
                    {
                        _status = "Connecting directly to Discord Cloud…";
                        try { Discord_Client_Connect(ref _client); } catch (Exception ex) { _status = "Connect error: " + ex.Message; }
                    }
                }
            });
        }
        catch (Exception ex)
        {
            lock (_lock) { _authInFlight = false; _status = "UpdateToken cb error: " + ex.Message; }
        }
    }

    private void OnClientStatusChanged(DiscordClientStatus status, int error, int errorDetail, IntPtr userData)
    {
        string det = "", st = "", img = "", txt = "";
        bool pushNow = false;
        lock (_lock)
        {
            Log.Info(Tag, $"Discord Client status={status} err={error} detail={errorDetail}");
            if (status == DiscordClientStatus.Ready)
            {
                _cloudReady = true;
                _connected = true;
                _lastHash = "";
                _status = "Connected to Discord Cloud (PC-free!)";
                det = _lastDetails; st = _lastState; img = _lastImgUrl; txt = _lastImgTxt;
                pushNow = !string.IsNullOrEmpty(det) || !string.IsNullOrEmpty(st);
            }
            else if (status == DiscordClientStatus.Connecting || status == DiscordClientStatus.Reconnecting || status == DiscordClientStatus.Connected)
            {
                _status = $"Discord Cloud: {status}…";
            }
            else if (status == DiscordClientStatus.Disconnected)
            {
                _cloudReady = false;
                if (_cloudSignedIn && _enabled)
                    _status = error != 0 ? $"Disconnected (code {error}/{errorDetail})" : "Disconnected — reconnecting…";
            }
        }
        if (pushNow)
            _ = Task.Run(() => UpdatePresence(det, st, img, txt));
    }

    private void LoadSavedTokensLocked()
    {
        try
        {
            if (string.IsNullOrEmpty(_tokenStorePath) || !File.Exists(_tokenStorePath)) return;
            using var doc = JsonDocument.Parse(File.ReadAllText(_tokenStorePath));
            var r = doc.RootElement;
            ulong savedApp = r.TryGetProperty("appId", out var aEl) && ulong.TryParse(aEl.GetString(), out var aid) ? aid : 0;
            if (savedApp != 0 && savedApp != _appId) return;
            _accessToken = r.TryGetProperty("accessToken", out var ac) ? (ac.GetString() ?? "") : "";
            _refreshToken = r.TryGetProperty("refreshToken", out var rf) ? (rf.GetString() ?? "") : "";
            _expiresAtUnix = r.TryGetProperty("expiresAtUnix", out var ex) ? ex.GetInt64() : 0;
            _cloudSignedIn = !string.IsNullOrWhiteSpace(_accessToken) || !string.IsNullOrWhiteSpace(_refreshToken);
        }
        catch { }
    }

    private void SaveTokensLocked()
    {
        try
        {
            if (string.IsNullOrEmpty(_tokenStorePath)) return;
            Directory.CreateDirectory(Path.GetDirectoryName(_tokenStorePath)!);
            var json = JsonSerializer.Serialize(new
            {
                appId = _appId.ToString(),
                accessToken = _accessToken,
                refreshToken = _refreshToken,
                expiresAtUnix = _expiresAtUnix,
            }, new JsonSerializerOptions { WriteIndented = true });
            File.WriteAllText(_tokenStorePath, json);
        }
        catch { }
    }

    private static string GetDefaultPresenceScopesSafe()
    {
        try
        {
            Discord_Client_GetDefaultPresenceScopes(out var ds);
            var s = ReadAndFreeDiscordString(ds);
            if (!string.IsNullOrWhiteSpace(s)) return s;
        }
        catch { }
        return OAuthScopes;
    }

    private static string Base64Url(byte[] bytes) =>
        Convert.ToBase64String(bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_');

    public void UpdatePresence(string details, string state, string? largeImageUrl = null, string? largeText = null)
    {
        bool retryCloud = false;
        lock (_lock)
        {
            if (_disposed) return;
            _lastDetails = details;
            _lastState = state;
            _lastImgUrl = largeImageUrl ?? "";
            _lastImgTxt = largeText ?? "";
            if (!_enabled) return;
            if (!EnsureInitializedLocked()) return;

            if (_cloudSignedIn && !_cloudReady && !_authInFlight)
                retryCloud = true;

            string img = string.IsNullOrWhiteSpace(largeImageUrl) ? OpenMixIconUrl : largeImageUrl.Trim();
            string imgTxt = string.IsNullOrWhiteSpace(largeText) ? "OpenMix Mobile · DropMix Tabletop" : largeText.Trim();
            string hash = $"{_appId}|{_cloudReady}|{details}|{state}|{img}|{imgTxt}";
            long nowMs = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
            // Periodic 25s heartbeat keeps presence alive even when idle or backgrounded in Auto-DJ!
            if (hash == _lastHash && (_connected || _cloudReady) && (nowMs - _lastPushUnixMs) < 25000)
                return;
            _lastHash = hash;
            _lastPushUnixMs = nowMs;

            var act = new DiscordActivity();
            var assets = new DiscordActivityAssets();
            var ts = new DiscordActivityTimestamps();
            var allocs = new List<IntPtr>();
            try
            {
                Discord_Activity_Init(ref act);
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
                if (!_cloudReady) _connected = false;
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
        if (retryCloud)
            TryConnectSavedTokens();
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
                    _status = _cloudReady
                        ? "Connected to Discord Cloud (works without PC!)"
                        : "Connected to Discord Android app (Sign in for PC-free background RPC)";
                    Log.Info(Tag, $"Rich Presence updated ({(_cloudReady ? "Cloud" : "Local IPC")})!");
                }
                else
                {
                    _connected = _cloudReady;
                    _lastHash = "";
                    if (!_cloudReady)
                        _status = string.IsNullOrWhiteSpace(msg) ? "Sign in with Discord (below) for PC-free mobile RPC" : msg;
                    Log.Warn(Tag, $"Rich Presence callback error: {msg}");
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
            string txt = ReadDiscordStringNonOwning(message);
            if (string.IsNullOrEmpty(txt)) return;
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

    private static string ReadDiscordStringNonOwning(DiscordString ds)
    {
        if (ds.Ptr == IntPtr.Zero || ds.Size == 0) return "";
        int len = (int)Math.Min((ulong)ds.Size, 4096UL);
        byte[] buf = new byte[len];
        Marshal.Copy(ds.Ptr, buf, 0, len);
        return Encoding.UTF8.GetString(buf).Trim();
    }

    private static string ReadAndFreeDiscordString(DiscordString ds)
    {
        if (ds.Ptr == IntPtr.Zero || ds.Size == 0) return "";
        try { return ReadDiscordStringNonOwning(ds); }
        finally { try { Discord_Free(ds.Ptr); } catch { } }
    }

    public object GetStatus()
    {
        lock (_lock)
        {
            return new
            {
                enabled = _enabled,
                connected = _connected || _cloudReady,
                cloudSignedIn = _cloudSignedIn,
                cloudReady = _cloudReady,
                redirectUri = _redirectUri,
                defaultRedirectUri = OAuthRedirectUri,
                deepLinkRedirectUri = $"discord-{_appId}://authorize/callback",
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
                try { Discord_Client_Disconnect(ref _client); } catch { }
                try { Discord_RunCallbacks(); } catch { }
                try { Discord_Client_Drop(ref _client); } catch { }
                _client.Opaque = IntPtr.Zero;
            }
            _initialized = false;
            _connected = false;
            _cloudReady = false;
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

    private enum DiscordAuthorizationTokenType : int { User = 0, Bearer = 1 }

    private enum DiscordClientStatus : int
    {
        Disconnected = 0,
        Connecting = 1,
        Connected = 2,
        Ready = 3,
        Reconnecting = 4,
        Disconnecting = 5,
        HttpWait = 6,
    }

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

    [UnmanagedFunctionPointer(CallingConvention.Cdecl)]
    private delegate void TokenExchangeCb(IntPtr result, DiscordString accessToken, DiscordString refreshToken, DiscordAuthorizationTokenType tokenType, int expiresIn, DiscordString scopes, IntPtr userData);

    [UnmanagedFunctionPointer(CallingConvention.Cdecl)]
    private delegate void UpdateTokenCb(IntPtr result, IntPtr userData);

    [UnmanagedFunctionPointer(CallingConvention.Cdecl)]
    private delegate void OnStatusChangedCb(DiscordClientStatus status, int error, int errorDetail, IntPtr userData);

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
    private static extern void Discord_Client_SetStatusChangedCallback(ref DiscordClient self, OnStatusChangedCb callback, IntPtr freeFn, IntPtr userData);

    [DllImport(Lib, CallingConvention = CallingConvention.Cdecl)]
    private static extern void Discord_Client_GetDefaultPresenceScopes(out DiscordString returnValue);

    [DllImport(Lib, CallingConvention = CallingConvention.Cdecl)]
    private static extern void Discord_Client_GetToken(ref DiscordClient self, ulong applicationId, DiscordString code, DiscordString codeVerifier, DiscordString redirectUri, TokenExchangeCb callback, IntPtr freeFn, IntPtr userData);

    [DllImport(Lib, CallingConvention = CallingConvention.Cdecl)]
    private static extern void Discord_Client_RefreshToken(ref DiscordClient self, ulong applicationId, DiscordString refreshToken, TokenExchangeCb callback, IntPtr freeFn, IntPtr userData);

    [DllImport(Lib, CallingConvention = CallingConvention.Cdecl)]
    private static extern void Discord_Client_UpdateToken(ref DiscordClient self, DiscordAuthorizationTokenType tokenType, DiscordString token, UpdateTokenCb callback, IntPtr freeFn, IntPtr userData);

    [DllImport(Lib, CallingConvention = CallingConvention.Cdecl)]
    private static extern void Discord_Client_Connect(ref DiscordClient self);

    [DllImport(Lib, CallingConvention = CallingConvention.Cdecl)]
    private static extern void Discord_Client_Disconnect(ref DiscordClient self);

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

using Android.Content;
using Android.Graphics;
using Android.Media;
using Android.Media.Session;
using Android.OS;
using Android.Util;

namespace OpenMix.Android;

/// <summary>
/// Publishes an official Android MediaSession for OpenMix's live mix so Pano Scrobbler
/// (local Mobile Discord RPC &amp; Last.fm), lock-screen controls, and Bluetooth/Watch media
/// controls automatically see the active DropMix mix title, artist, BPM/key, and cover art.
/// </summary>
public sealed class OpenMixMediaSession : IDisposable
{
    private const string Tag = "OpenMixMedia";
    private readonly MediaSession _session;
    private readonly Action _onPlay;
    private readonly Action _onPause;
    private readonly Action _onNext;
    private readonly object _lock = new();
    private string _lastHash = "";
    private string _lastArtPath = "";
    private Bitmap? _cachedArt;
    private bool _disposed;

    public bool IsPublishing { get; private set; }

    public OpenMixMediaSession(Context context, Action onPlay, Action onPause, Action onNext)
    {
        _onPlay = onPlay;
        _onPause = onPause;
        _onNext = onNext;
        _session = new MediaSession(context, "OpenMixLiveMix");
        _session.SetCallback(new SessionCallback(this), new Handler(Looper.MainLooper!));
        _session.SetPlaybackState(new PlaybackState.Builder()
            .SetActions(PlaybackState.ActionPlay | PlaybackState.ActionPause | PlaybackState.ActionPlayPause | PlaybackState.ActionSkipToNext | PlaybackState.ActionStop)
            .SetState(PlaybackStateCode.Stopped, 0, 1.0f)
            .Build());
    }

    public void Update(bool enabled, bool playing, bool paused, string title, string artist, string album, string? artFilePath)
    {
        lock (_lock)
        {
            if (_disposed) return;
            if (!enabled || (!playing && !paused))
            {
                if (IsPublishing)
                {
                    IsPublishing = false;
                    _lastHash = "";
                    try
                    {
                        _session.SetPlaybackState(new PlaybackState.Builder()
                            .SetActions(PlaybackState.ActionPlay | PlaybackState.ActionPause | PlaybackState.ActionPlayPause | PlaybackState.ActionSkipToNext)
                            .SetState(PlaybackStateCode.Stopped, 0, 0f)
                            .Build());
                        _session.Active = false;
                    }
                    catch (Exception ex) { Log.Warn(Tag, $"MediaSession stop failed: {ex.Message}"); }
                }
                return;
            }

            string artKey = artFilePath ?? "";
            string hash = $"{(paused ? 'P' : 'L')}|{title}|{artist}|{album}|{artKey}";
            if (hash == _lastHash && IsPublishing) return;
            _lastHash = hash;

            try
            {
                if (!string.Equals(artKey, _lastArtPath, StringComparison.Ordinal))
                {
                    _lastArtPath = artKey;
                    var old = _cachedArt;
                    _cachedArt = (!string.IsNullOrEmpty(artKey) && File.Exists(artKey))
                        ? BitmapFactory.DecodeFile(artKey)
                        : null;
                    try { old?.Recycle(); } catch { }
                }

                var meta = new MediaMetadata.Builder()
                    .PutString(MediaMetadata.MetadataKeyTitle, title)
                    .PutString(MediaMetadata.MetadataKeyDisplayTitle, title)
                    .PutString(MediaMetadata.MetadataKeyArtist, artist)
                    .PutString(MediaMetadata.MetadataKeyAlbumArtist, artist)
                    .PutString(MediaMetadata.MetadataKeyAlbum, album)
                    .PutString(MediaMetadata.MetadataKeyDisplaySubtitle, artist)
                    .PutLong(MediaMetadata.MetadataKeyDuration, 240_000L);
                if (_cachedArt != null && !_cachedArt.IsRecycled)
                    meta.PutBitmap(MediaMetadata.MetadataKeyAlbumArt, _cachedArt);

                _session.SetMetadata(meta.Build());
                _session.SetPlaybackState(new PlaybackState.Builder()
                    .SetActions(PlaybackState.ActionPlay | PlaybackState.ActionPause | PlaybackState.ActionPlayPause | PlaybackState.ActionSkipToNext | PlaybackState.ActionStop)
                    .SetState(paused ? PlaybackStateCode.Paused : PlaybackStateCode.Playing, 0, paused ? 0f : 1.0f)
                    .Build());
                if (!_session.Active) _session.Active = true;
                IsPublishing = true;
            }
            catch (Exception ex) { Log.Warn(Tag, $"MediaSession update failed: {ex.Message}"); }
        }
    }

    public void Dispose()
    {
        lock (_lock)
        {
            if (_disposed) return;
            _disposed = true;
            IsPublishing = false;
            try { _session.Active = false; } catch { }
            try { _session.Release(); } catch { }
            try { _cachedArt?.Recycle(); } catch { }
            _cachedArt = null;
        }
    }

    private sealed class SessionCallback : MediaSession.Callback
    {
        private readonly OpenMixMediaSession _owner;
        public SessionCallback(OpenMixMediaSession owner) => _owner = owner;
        public override void OnPlay() { try { _owner._onPlay(); } catch { } }
        public override void OnPause() { try { _owner._onPause(); } catch { } }
        public override void OnStop() { try { _owner._onPause(); } catch { } }
        public override void OnSkipToNext() { try { _owner._onNext(); } catch { } }
    }
}

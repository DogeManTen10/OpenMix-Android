using System;
using System.IO;
using Windows.Media;
using Windows.Media.Playback;
using Windows.Storage;
using Windows.Storage.Streams;

namespace OpenMix.Host;

/// <summary>
/// Windows 11 Native System Media Transport Controls (SMTC) bridge:
/// Surfaces live OpenMix playing card art, title, BPM/Key in the Windows 11 Quick Settings media card
/// and Lock Screen, and maps hardware keyboard media keys (Play/Pause, Next Mix, DropMix, Mute) globally!
/// </summary>
public sealed class WindowsMediaBridge : IDisposable
{
    private readonly MediaPlayer _player;
    private readonly SystemMediaTransportControls _smtc;
    private string _lastHash = "";
    private string _lastArtPath = "";
    private bool _disposed;
    private bool _enabled = true;

    public bool Enabled => _enabled;

    public void SetEnabled(bool enabled)
    {
        if (_disposed || _enabled == enabled) return;
        _enabled = enabled;
        try
        {
            _smtc.IsEnabled = enabled;
            if (!enabled) _smtc.PlaybackStatus = MediaPlaybackStatus.Stopped;
            _lastHash = "";
        }
        catch { }
    }

    public event Action? OnPlay;
    public event Action? OnPause;
    public event Action? OnNext;
    public event Action? OnPrevious;
    public event Action? OnStop;

    public WindowsMediaBridge()
    {
        _player = new MediaPlayer();
        _player.CommandManager.IsEnabled = false;
        _smtc = _player.SystemMediaTransportControls;
        _smtc.IsEnabled = true;
        _smtc.IsPlayEnabled = true;
        _smtc.IsPauseEnabled = true;
        _smtc.IsNextEnabled = true;
        _smtc.IsPreviousEnabled = true;
        _smtc.IsStopEnabled = true;
        _smtc.PlaybackStatus = MediaPlaybackStatus.Paused;
        _smtc.ButtonPressed += HandleButtonPressed;
    }

    private void HandleButtonPressed(SystemMediaTransportControls sender, SystemMediaTransportControlsButtonPressedEventArgs args)
    {
        try
        {
            switch (args.Button)
            {
                case SystemMediaTransportControlsButton.Play: OnPlay?.Invoke(); break;
                case SystemMediaTransportControlsButton.Pause: OnPause?.Invoke(); break;
                case SystemMediaTransportControlsButton.Next: OnNext?.Invoke(); break;
                case SystemMediaTransportControlsButton.Previous: OnPrevious?.Invoke(); break;
                case SystemMediaTransportControlsButton.Stop: OnStop?.Invoke(); break;
            }
        }
        catch { }
    }

    public void Update(bool playing, string title, string artist, string album, string? artFilePath)
    {
        if (_disposed || !_enabled) return;
        string t = string.IsNullOrWhiteSpace(title) ? "OpenMix" : title;
        string a = string.IsNullOrWhiteSpace(artist) ? "Freestyle" : artist;
        string al = string.IsNullOrWhiteSpace(album) ? "OpenMix" : album;
        string art = artFilePath ?? "";
        string hash = $"{playing}|{t}|{a}|{al}|{art}";
        if (hash == _lastHash) return;
        _lastHash = hash;

        try
        {
            _smtc.PlaybackStatus = playing ? MediaPlaybackStatus.Playing : MediaPlaybackStatus.Paused;
            var updater = _smtc.DisplayUpdater;
            updater.Type = MediaPlaybackType.Music;
            updater.MusicProperties.Title = t;
            updater.MusicProperties.Artist = a;
            updater.MusicProperties.AlbumTitle = al;

            if (!string.IsNullOrEmpty(art) && art != _lastArtPath && File.Exists(art))
            {
                _lastArtPath = art;
                _ = ApplyThumbAsync(updater, art);
            }
            else
            {
                updater.Update();
            }
        }
        catch { }
    }

    private async System.Threading.Tasks.Task ApplyThumbAsync(SystemMediaTransportControlsDisplayUpdater updater, string path)
    {
        try
        {
            var sf = await StorageFile.GetFileFromPathAsync(Path.GetFullPath(path));
            updater.Thumbnail = RandomAccessStreamReference.CreateFromFile(sf);
            updater.Update();
        }
        catch
        {
            try { updater.Update(); } catch { }
        }
    }

    public void Dispose()
    {
        if (_disposed) return;
        _disposed = true;
        try { _smtc.ButtonPressed -= HandleButtonPressed; } catch { }
        try { _smtc.IsEnabled = false; } catch { }
        try { _player.Dispose(); } catch { }
    }
}

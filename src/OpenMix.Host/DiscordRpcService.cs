using System.Buffers.Binary;
using System.IO.Pipes;
using System.Text;
using System.Text.Json;

namespace OpenMix.Host;

/// <summary>
/// Zero-dependency native Windows Discord Rich Presence (IPC v1 over \\.\pipe\discord-ipc-0..9).
/// Updates live with the current OpenMix game mode, BPM, musical key, and active songs on the board.
/// </summary>
sealed class DiscordRpcService : IDisposable
{
    public const string OpenMixIconUrl = "https://raw.githubusercontent.com/DogeManTen10/OpenMix-Android/main/docs/assets/icon-default.png";
    readonly object _lock = new();
    NamedPipeClientStream? _pipe;
    bool _enabled = true;
    string _clientId = "";
    bool _connected;
    string _statusText = "Set Discord App ID to connect";
    string _lastDetails = "";
    string _lastState = "";
    string _lastLargeImage = OpenMixIconUrl;
    string _lastLargeText = "OpenMix PC · DropMix Tabletop";
    string _lastSentHash = "";
    long _startUnix = DateTimeOffset.UtcNow.ToUnixTimeSeconds();
    bool _disposed;

    public bool Enabled { get { lock (_lock) return _enabled; } }
    public string ClientId { get { lock (_lock) return _clientId; } }
    public bool Connected { get { lock (_lock) return _connected; } }

    public void Configure(bool enabled, string? clientId)
    {
        bool changed;
        lock (_lock)
        {
            string normId = (clientId ?? "").Trim();
            changed = _enabled != enabled || !string.Equals(_clientId, normId, StringComparison.Ordinal);
            _enabled = enabled;
            _clientId = normId;
            if (!enabled)
            {
                _statusText = "Disabled";
                ClearAndDisconnectLocked();
                return;
            }
            if (string.IsNullOrEmpty(_clientId))
            {
                _statusText = "Needs Discord App Client ID";
                DisconnectLocked();
                return;
            }
            if (changed)
            {
                DisconnectLocked();
                _lastSentHash = "";
            }
        }
        if (changed) _ = Task.Run(() => TryConnectAndPush());
    }

    public object GetStatus()
    {
        lock (_lock)
        {
            return new
            {
                enabled = _enabled,
                connected = _connected,
                clientId = _clientId,
                status = _statusText,
                details = _lastDetails,
                state = _lastState,
                discordRunning = HasDiscordPipe(),
            };
        }
    }

    static bool HasDiscordPipe()
    {
        try
        {
            return Directory.GetFiles(@"\\.\pipe\").Any(p => p.Contains("discord-ipc-", StringComparison.OrdinalIgnoreCase));
        }
        catch { return false; }
    }

    public void UpdatePresence(string details, string state, string? largeImageUrl = null, string? largeText = null)
    {
        lock (_lock)
        {
            if (_disposed) return;
            _lastDetails = details;
            _lastState = state;
            _lastLargeImage = string.IsNullOrWhiteSpace(largeImageUrl) ? OpenMixIconUrl : largeImageUrl.Trim();
            _lastLargeText = string.IsNullOrWhiteSpace(largeText) ? "OpenMix PC · DropMix Tabletop" : largeText.Trim();
            if (!_enabled || string.IsNullOrEmpty(_clientId)) return;
            string h = $"{details}|{state}|{_lastLargeImage}|{_lastLargeText}";
            if (_connected && h == _lastSentHash) return;
        }
        _ = Task.Run(() => TryConnectAndPush());
    }

    void TryConnectAndPush()
    {
        lock (_lock)
        {
            if (_disposed || !_enabled || string.IsNullOrEmpty(_clientId)) return;
            if (!_connected)
            {
                if (!ConnectLocked()) return;
            }
            try
            {
                string hash = $"{_lastDetails}|{_lastState}|{_lastLargeImage}|{_lastLargeText}";
                bool hasTrackArt = !string.Equals(_lastLargeImage, OpenMixIconUrl, StringComparison.Ordinal);
                object assetsObj = hasTrackArt
                    ? new { large_image = _lastLargeImage, large_text = _lastLargeText, small_image = OpenMixIconUrl, small_text = "OpenMix" }
                    : new { large_image = _lastLargeImage, large_text = _lastLargeText };
                var payload = new
                {
                    cmd = "SET_ACTIVITY",
                    args = new
                    {
                        pid = Environment.ProcessId,
                        activity = new
                        {
                            details = string.IsNullOrWhiteSpace(_lastDetails) ? "Mixing on OpenMix PC" : _lastDetails,
                            state = string.IsNullOrWhiteSpace(_lastState) ? "Ready on the decks" : _lastState,
                            timestamps = new { start = _startUnix },
                            assets = assetsObj,
                        }
                    },
                    nonce = Guid.NewGuid().ToString("N"),
                };
                SendFrameLocked(1, JsonSerializer.Serialize(payload));
                _lastSentHash = hash;
                _statusText = "Connected to Discord";
            }
            catch (Exception ex)
            {
                _statusText = "Disconnected (" + ex.Message + ")";
                DisconnectLocked();
            }
        }
    }

    bool ConnectLocked()
    {
        DisconnectLocked();
        for (int i = 0; i < 10; i++)
        {
            NamedPipeClientStream? pipe = null;
            try
            {
                pipe = new NamedPipeClientStream(".", $"discord-ipc-{i}", PipeDirection.InOut, PipeOptions.None);
                pipe.Connect(350);
                _pipe = pipe;
                SendFrameLocked(0, JsonSerializer.Serialize(new { v = 1, client_id = _clientId }));
                var (op, resp) = ReadFrameLocked();
                if (op == 1 && resp.Contains("READY", StringComparison.OrdinalIgnoreCase))
                {
                    _connected = true;
                    _statusText = "Connected to Discord";
                    return true;
                }
                if (resp.Contains("Invalid Client ID", StringComparison.OrdinalIgnoreCase))
                {
                    _statusText = "Invalid Discord Client ID";
                    DisconnectLocked();
                    return false;
                }
                DisconnectLocked();
            }
            catch
            {
                try { pipe?.Dispose(); } catch { }
                _pipe = null;
            }
        }
        _statusText = HasDiscordPipe() ? "Could not handshake (check Client ID)" : "Discord not running";
        return false;
    }

    void SendFrameLocked(int op, string json)
    {
        if (_pipe == null || !_pipe.IsConnected) throw new IOException("Pipe closed");
        byte[] body = Encoding.UTF8.GetBytes(json);
        byte[] buf = new byte[8 + body.Length];
        BinaryPrimitives.WriteInt32LittleEndian(buf.AsSpan(0, 4), op);
        BinaryPrimitives.WriteInt32LittleEndian(buf.AsSpan(4, 4), body.Length);
        Buffer.BlockCopy(body, 0, buf, 8, body.Length);
        _pipe.Write(buf, 0, buf.Length);
        _pipe.Flush();
    }

    (int Op, string Json) ReadFrameLocked()
    {
        if (_pipe == null || !_pipe.IsConnected) return (-1, "");
        byte[] hdr = new byte[8];
        int got = ReadExact(_pipe, hdr, 8);
        if (got < 8) return (-1, "");
        int op = BinaryPrimitives.ReadInt32LittleEndian(hdr.AsSpan(0, 4));
        int len = BinaryPrimitives.ReadInt32LittleEndian(hdr.AsSpan(4, 4));
        if (len <= 0 || len > 256_000) return (op, "");
        byte[] body = new byte[len];
        int bgot = ReadExact(_pipe, body, len);
        return (op, Encoding.UTF8.GetString(body, 0, bgot));
    }

    static int ReadExact(Stream s, byte[] buf, int count)
    {
        int total = 0;
        while (total < count)
        {
            int n = s.Read(buf, total, count - total);
            if (n <= 0) break;
            total += n;
        }
        return total;
    }

    void ClearAndDisconnectLocked()
    {
        if (_connected && _pipe != null)
        {
            try
            {
                SendFrameLocked(1, JsonSerializer.Serialize(new
                {
                    cmd = "SET_ACTIVITY",
                    args = new { pid = Environment.ProcessId, activity = (object?)null },
                    nonce = Guid.NewGuid().ToString("N"),
                }));
            }
            catch { }
        }
        DisconnectLocked();
    }

    void DisconnectLocked()
    {
        _connected = false;
        try { _pipe?.Dispose(); } catch { }
        _pipe = null;
    }

    public void Dispose()
    {
        lock (_lock)
        {
            if (_disposed) return;
            _disposed = true;
            ClearAndDisconnectLocked();
        }
    }
}

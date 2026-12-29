#pragma warning disable CA1422
using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Android.App;
using Android.Bluetooth;
using Android.Bluetooth.LE;
using Android.Content;
using Android.OS;
using Android.Util;
using Java.Util;
using OpenMix.Board;

[assembly: UsesPermission(global::Android.Manifest.Permission.BluetoothScan)]
[assembly: UsesPermission(global::Android.Manifest.Permission.BluetoothConnect)]
[assembly: UsesPermission(global::Android.Manifest.Permission.AccessFineLocation)]

namespace OpenMix.Android;

public sealed class AndroidDropMixBoard : IDisposable
{
private const string Tag = "OpenMixBLE";
private static readonly UUID CccdUuid = UUID.FromString("00002902-0000-1000-8000-00805f9b34fb")!;
private static readonly ParcelUuid BoardServiceParcel = ParcelUuid.FromString(BoardUuids.Service.ToString())!;
private readonly Context _context;
private readonly BluetoothAdapter? _adapter;
private BluetoothLeScanner? _scanner;
private BluetoothGatt? _gatt;
private BluetoothGattCharacteristic? _reqOp, _dataTx, _opSts, _btnSts, _imdLed, _ledBrtSeq, _ledTime, _battery;
private BoardScanCallback? _scanCb;
private BoardGattCallback? _gattCb;
private readonly BoardProtocol.FrameReassembler _reassembler = new();
private readonly SlotTracker _tracker = new();
private readonly List<ulong>[] _slotUids = Enumerable.Range(0, 5).Select(_ => new List<ulong>()).ToArray();
private readonly SemaphoreSlim _writeLock = new(1, 1);
private readonly SemaphoreSlim _reqLock = new(1, 1);
private TaskCompletionSource<bool>? _writeTcs;
private TaskCompletionSource<byte[]?>? _readTcs;
private TaskCompletionSource<BoardProtocol.Frame>? _pending;
private CancellationTokenSource? _pollCts;
private bool _scanning;
private bool _connecting;
private bool _manualDisconnect;
private bool _disposed;

public event Action<string>? StateChanged;
public event Action<string>? Connected;
public event Action? Disconnected;
public event Action<CardEvent>? CardChanged;
public event Action<CardEvent, ulong?>? CardChangedWithUid;
public event Action? DropMixButtonPressed;
public event Action<int>? BatteryLevelChanged;

public Func<bool>? SuspendPolling { get; set; }
public Func<ushort, bool>? NeedsUidCheck { get; set; }
public Func<string?>? ExcludeAddress { get; set; }
public string? DeviceName { get; private set; }
public string? DeviceAddress { get; private set; }
public int LastRssi { get; private set; }
public int[] SlotReadCounts { get; } = new int[5];
public DateTime[] SlotLastReadUtc { get; } = new DateTime[5];
public double LedDimmer { get; set; } = 1.0;
public bool IsConnected => _gatt != null && _reqOp != null;
public int CardCount => _tracker.Heights().total;

public AndroidDropMixBoard(Context context)
{
    _context = context;
    var mgr = (BluetoothManager?)context.GetSystemService(Context.BluetoothService);
    _adapter = mgr?.Adapter;
}

public IReadOnlyList<Cti>[] Contents() =>
    Enumerable.Range(0, 5).Select(i => _tracker.Contents((Slot)i)).ToArray();

public void Seed(IReadOnlyList<Cti>[] stacks)
{
    for (int i = 0; i < 5 && i < stacks.Length; i++)
        _tracker.ApplyFullRead((Slot)i, stacks[i]);
}

public async Task<ulong[]> ReadUidsAsync(Slot slot, CancellationToken ct = default, int timeoutMs = 2500)
{
    if (_reqOp == null) return Array.Empty<ulong>();
    var f = await RequestAsync(BoardProtocol.BuildReadUids(BoardProtocol.SlotMaskBit(slot)), ct, timeoutMs);
    return f.Opcode == BoardProtocol.OpReadUids ? BoardProtocol.ParseUids(f.Payload) : Array.Empty<ulong>();
}

public async Task<byte[]> ReadSignatureAsync(ulong uid, CancellationToken ct = default)
{
    if (_reqOp == null) return Array.Empty<byte>();
    var f = await RequestAsync(BoardProtocol.BuildSignatureRequest(uid), ct, 4000);
    return f.Payload.Length <= 3 ? Array.Empty<byte>() : f.Payload;
}

public async Task<int> ReadBatteryPercentAsync(CancellationToken ct = default)
{
    var gatt = _gatt;
    var bat = _battery;
    if (gatt == null || bat == null) return -1;
    if (!await _writeLock.WaitAsync(300, ct)) return -1;
    try
    {
        if (_gatt == null || _battery == null) return -1;
        _readTcs = new TaskCompletionSource<byte[]?>(TaskCreationOptions.RunContinuationsAsynchronously);
        if (!_gatt.ReadCharacteristic(_battery))
        {
            _readTcs.TrySetResult(null);
            return -1;
        }
        var done = await Task.WhenAny(_readTcs.Task, Task.Delay(600, ct));
        if (done != _readTcs.Task) return -1;
        var val = _readTcs.Task.Result;
        if (val == null || val.Length == 0) return -1;
        int pct = val[0];
        BatteryLevelChanged?.Invoke(pct);
        return pct;
    }
    finally
    {
        _readTcs = null;
        _writeLock.Release();
    }
}

public Task<bool> SetLedsRawAsync(byte[] bytes20, CancellationToken ct = default) =>
    _imdLed != null ? WriteCharAsync(_imdLed, bytes20, ct) : Task.FromResult(false);

public Task<bool> SetBrightnessRawAsync(byte[] bytes20, CancellationToken ct = default)
{
    if (_ledBrtSeq == null) return Task.FromResult(false);
    double dim = Math.Clamp(LedDimmer, 0.0, 1.0);
    if (dim < 0.99 && bytes20.Length > 0)
    {
        var scaled = new byte[bytes20.Length];
        for (int i = 0; i < bytes20.Length; i++)
        {
            int hi = (int)Math.Round(((bytes20[i] >> 4) & 0xF) * dim);
            int lo = (int)Math.Round((bytes20[i] & 0xF) * dim);
            scaled[i] = (byte)((Math.Clamp(hi, 0, 15) << 4) | Math.Clamp(lo, 0, 15));
        }
        bytes20 = scaled;
    }
    return TryWriteBrightnessAsync(_ledBrtSeq, bytes20, ct);
}

public Task<bool> SetLedStepTimeAsync(byte value = 0x14, CancellationToken ct = default) =>
    _ledTime != null ? WriteCharAsync(_ledTime, BoardProtocol.LedTime(value), ct) : Task.FromResult(false);

private async Task<bool> TryWriteBrightnessAsync(BluetoothGattCharacteristic ch, byte[] data, CancellationToken ct = default)
{
    if (!await _writeLock.WaitAsync(150, ct)) return false;
    try
    {
        if (_gatt == null) return false;
        _writeTcs = new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
        var writeType = ch.Properties.HasFlag(GattProperty.WriteNoResponse) && !ch.Properties.HasFlag(GattProperty.Write)
            ? GattWriteType.NoResponse
            : GattWriteType.Default;
        ch.SetValue(data);
        ch.WriteType = writeType;
        bool started = _gatt.WriteCharacteristic(ch);
        if (!started) { _writeTcs.TrySetResult(false); return false; }
        var done = await Task.WhenAny(_writeTcs.Task, Task.Delay(200, ct));
        return done == _writeTcs.Task && _writeTcs.Task.Result;
    }
    finally
    {
        _writeLock.Release();
    }
}

public void StartScan()
{
        try
        {
    _manualDisconnect = false;
    if (_disposed || _adapter == null || !_adapter.IsEnabled)
    {
        Log.Warn(Tag, "Bluetooth adapter unavailable or disabled.");
        StateChanged?.Invoke("failed");
        return;
    }
    StopScan();
    _connecting = false;
    _scanner = _adapter.BluetoothLeScanner;
    if (_scanner == null) { Log.Warn(Tag, "BluetoothLeScanner is null."); StateChanged?.Invoke("failed"); return; }

    _scanCb = new BoardScanCallback(this);
    // If the user paired or connected the DropMix board via Android/Google TV Bluetooth Settings, connect directly
    try
    {
        var mgr = (BluetoothManager?)_context.GetSystemService(Context.BluetoothService);
        var connected = mgr?.GetConnectedDevices(ProfileType.Gatt);
        if (connected != null)
        {
            foreach (var d in connected)
            {
                string dn = "";
                try { dn = d.Name ?? ""; } catch { }
                if (dn.StartsWith(BoardUuids.NamePrefix, StringComparison.OrdinalIgnoreCase))
                {
                    var excl = ExcludeAddress?.Invoke();
                    if (!string.IsNullOrEmpty(excl) && string.Equals(d.Address, excl, StringComparison.OrdinalIgnoreCase))
                        continue;
                    Log.Info(Tag, $"Found already-connected DropMix GATT device: {dn} ({d.Address})");
                    OnDeviceFound(d, -40);
                    return;
                }
            }
        }
    }
    catch (Exception ex) { Log.Warn(Tag, $"Connected GATT check skipped: {ex.Message}"); }

    var settings = new ScanSettings.Builder()
        .SetScanMode(global::Android.Bluetooth.LE.ScanMode.LowLatency)
        .Build();

    _scanning = true;
    StateChanged?.Invoke("scanning");
    Log.Info(Tag, "Starting BLE scan for DropMix...");
    _scanner.StartScan(null, settings, _scanCb);
        }
        catch (global::Java.Lang.SecurityException ex)
        {
            Log.Warn(Tag, $"StartScan skipped (missing permission): {ex.Message}");
            _scanning = false;
            StateChanged?.Invoke("failed");
        }
}

public void StopScan()
{
    var scanner = _scanner;
    var cb = _scanCb;
    bool wasScanning = _scanning;
    _scanning = false;
    if (wasScanning && scanner != null && cb != null)
    {
        try { scanner.StopScan(cb); } catch { }
    }
}

public void DisconnectManual()
{
    _manualDisconnect = true;
    try { _pollCts?.Cancel(); } catch { }
    StopScan();
    _connecting = false;
    var g = _gatt;
    _gatt = null;
    try { g?.Disconnect(); } catch { }
    try { g?.Close(); } catch { }
    _reqOp = _dataTx = _opSts = _btnSts = _imdLed = _ledBrtSeq = _ledTime = _battery = null;
    StateChanged?.Invoke("disconnected");
}

private void OnDeviceFound(BluetoothDevice device, int rssi)
{
    if (_connecting || _disposed) return;
    var excl = ExcludeAddress?.Invoke();
    if (!string.IsNullOrEmpty(excl) && string.Equals(device.Address, excl, StringComparison.OrdinalIgnoreCase))
        return;
    LastRssi = rssi;
    DeviceAddress = device.Address;
    Log.Info(Tag, $"Found DropMix board: {device.Name} ({device.Address}) RSSI={rssi}");
    _connecting = true;
    StopScan();
    try
    {
        _gattCb = new BoardGattCallback(this);
        _gatt = device.ConnectGatt(_context, false, _gattCb, BluetoothTransports.Le);
        if (_gatt == null)
        {
            _connecting = false;
            StateChanged?.Invoke("failed");
        }
    }
    catch (Exception ex)
    {
        Log.Error(Tag, $"ConnectGatt threw: {ex.Message}");
        _connecting = false;
        StateChanged?.Invoke("failed");
    }
}

private void StartPolling()
{
    _pollCts?.Cancel();
    _pollCts = new CancellationTokenSource();
    var ct = _pollCts.Token;

    Task.Run(async () =>
    {
        Log.Info(Tag, "Starting card poll loop...");
        while (!ct.IsCancellationRequested && _gatt != null)
        {
            try
            {
                if (SuspendPolling?.Invoke() == true)
                {
                    await Task.Delay(120, ct);
                    continue;
                }
                var (total, tallest) = _tracker.Heights();
                var readSize = total < 10 && tallest < 4 ? BoardProtocol.ReadSize.Tiny
                    : tallest <= 6 && total < 25 ? BoardProtocol.ReadSize.Small
                    : total < 45 && tallest < 10 ? BoardProtocol.ReadSize.Medium
                    : BoardProtocol.ReadSize.Large;

                var poll = await RequestAsync(BoardProtocol.BuildPoll(0x1F, readSize), ct);
                if (poll.Opcode == BoardProtocol.OpPoll)
                {
                    var summaries = BoardProtocol.ParsePoll(poll.Payload);
                    var events = _tracker.Update(summaries, out var needFullRead);
                    await EmitCardEventsAsync(events, ct);

                    foreach (var slot in needFullRead)
                    {
                        var read = await RequestAsync(BoardProtocol.BuildReadCtis(BoardProtocol.SlotMaskBit(slot)), ct);
                        if (read.Opcode == BoardProtocol.OpReadCtis)
                        {
                            var ctis = BoardProtocol.ParseCtis(read.Payload);
                            await EmitCardEventsAsync(_tracker.ApplyFullRead(slot, ctis), ct);
                        }
                    }
                }
            }
            catch (System.OperationCanceledException) { break; }
            catch (Exception ex)
            {
                Log.Warn(Tag, $"Poll error: {ex.Message}");
            }
            try { await Task.Delay(80, ct); } catch { break; }
        }
    }, ct);
}

private async Task EmitCardEventsAsync(IReadOnlyList<CardEvent> events, CancellationToken ct)
{
    if (events.Count == 0) return;

    // Only read full 64-bit NFC UIDs on slots that actually involve a remapped CTI.
    // CRITICAL: Never send ReadUidsAsync to an empty slot (StackCount == 0 on lift) — the board does not respond
    // promptly to OpReadUids on empty slots, causing a 2.5–5s timeout delay when lifting custom cards!
    var uidsBySlot = new Dictionary<int, (List<ulong> added, List<ulong> removed)>();
    var check = NeedsUidCheck;
    if (check != null)
    {
        foreach (var slotGroup in events.Where(e => check(e.Cti.Value)).GroupBy(e => (int)e.Slot))
        {
            int slotIdx = slotGroup.Key;
            var prev = _slotUids[slotIdx];
            bool anyAdded = slotGroup.Any(e => e.Added);
            bool emptied = !anyAdded && slotGroup.All(e => e.StackCount == 0);

            if (emptied)
            {
                // Slot is completely empty: every previously tracked UID on this slot was removed — 0 ms latency!
                uidsBySlot[slotIdx] = (new List<ulong>(), new List<ulong>(prev));
                _slotUids[slotIdx] = new List<ulong>();
                continue;
            }

            if (!anyAdded)
            {
                // Partial lift on a stack: if every lifted CTI only had 0 or 1 matching UID tracked on this slot,
                // resolve immediately from cache without blocking on a slow BLE ReadUids round-trip.
                bool ambiguous = slotGroup.Any(e => prev.Count(u => BoardProtocol.CtiFromUid(u).Value == e.Cti.Value) > 1);
                if (!ambiguous)
                {
                    var rem = new List<ulong>();
                    var next = new List<ulong>(prev);
                    foreach (var ev in slotGroup)
                    {
                        int idx = next.FindLastIndex(u => BoardProtocol.CtiFromUid(u).Value == ev.Cti.Value);
                        if (idx >= 0) { rem.Add(next[idx]); next.RemoveAt(idx); }
                    }
                    _slotUids[slotIdx] = next;
                    uidsBySlot[slotIdx] = (new List<ulong>(), rem);
                    continue;
                }
            }

            try
            {
                var current = (await ReadUidsAsync((Slot)slotIdx, ct, timeoutMs: 550)).ToList();
                var added = current.Where(u => !prev.Contains(u)).ToList();
                var removed = prev.Where(u => !current.Contains(u)).ToList();
                _slotUids[slotIdx] = current;
                uidsBySlot[slotIdx] = (added, removed);
            }
            catch (Exception ex)
            {
                Log.Warn(Tag, $"UID check on slot {slotIdx + 1} failed: {ex.Message}");
            }
        }
    }

    foreach (var ev in events)
    {
        ulong? matchedUid = null;
        int slotIdx = (int)ev.Slot;
        if (uidsBySlot.TryGetValue(slotIdx, out var diff))
        {
            var pool = ev.Added ? diff.added : diff.removed;
            int idx = pool.FindIndex(u => BoardProtocol.CtiFromUid(u).Value == ev.Cti.Value);
            if (idx >= 0) { matchedUid = pool[idx]; pool.RemoveAt(idx); }
            else if (ev.Added)
            {
                // Fallback: pick any UID on this slot matching this CTI
                var fallback = _slotUids[slotIdx].LastOrDefault(u => BoardProtocol.CtiFromUid(u).Value == ev.Cti.Value);
                if (fallback != 0) matchedUid = fallback;
            }
        }
        Log.Info(Tag, $"Card {(ev.Added ? "placed" : "lifted")}: CTI={ev.Cti.Value} uid={(matchedUid is ulong u ? u.ToString("X16") : "-")} slot={slotIdx + 1} stack={ev.StackCount}");
        int si = (int)ev.Slot;
        if (si is >= 0 and < 5) { SlotReadCounts[si]++; SlotLastReadUtc[si] = DateTime.UtcNow; }
        CardChanged?.Invoke(ev);
        CardChangedWithUid?.Invoke(ev, matchedUid);
    }
}

private async Task<BoardProtocol.Frame> RequestAsync(byte[] request, CancellationToken ct, int timeoutMs = 1200)
{
    await _reqLock.WaitAsync(ct);
    try
    {
        var tcs = new TaskCompletionSource<BoardProtocol.Frame>(TaskCreationOptions.RunContinuationsAsynchronously);
        _pending = tcs;
        try
        {
            using var reg = ct.Register(() => tcs.TrySetCanceled());
            using var timeout = new CancellationTokenSource(timeoutMs);
            using var reg2 = timeout.Token.Register(() => tcs.TrySetException(new TimeoutException("Board poll timed out")));

            bool wrote = await WriteCharAsync(_reqOp!, request, ct);
            if (!wrote) throw new IOException("GATT write to REQ_OP failed");
            return await tcs.Task;
        }
        finally
        {
            _pending = null;
        }
    }
    finally
    {
        _reqLock.Release();
    }
}

private async Task<bool> WriteCharAsync(BluetoothGattCharacteristic ch, byte[] data, CancellationToken ct = default)
{
    await _writeLock.WaitAsync(ct);
    try
    {
        for (int attempt = 0; attempt < 3; attempt++)
        {
            if (_gatt == null) return false;
            _writeTcs = new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
            var writeType = ch.Properties.HasFlag(GattProperty.WriteNoResponse) && !ch.Properties.HasFlag(GattProperty.Write)
                ? GattWriteType.NoResponse
                : GattWriteType.Default;
            ch.SetValue(data);
            ch.WriteType = writeType;
            bool started = _gatt.WriteCharacteristic(ch);
            if (!started)
            {
                _writeTcs.TrySetResult(false);
                await Task.Delay(20, ct);
                continue;
            }
            var done = await Task.WhenAny(_writeTcs.Task, Task.Delay(400, ct));
            if (done == _writeTcs.Task && _writeTcs.Task.Result) return true;
            await Task.Delay(20, ct);
        }
        return false;
    }
    finally
    {
        _writeLock.Release();
    }
}

private void HandleNotify(BluetoothGattCharacteristic ch, byte[] raw)
{
    if (ch.Uuid == null || raw.Length == 0) return;
    var uuid = ch.Uuid.ToString();

    if (uuid.Equals(BoardUuids.DataTx.ToString(), StringComparison.OrdinalIgnoreCase))
    {
        var frame = _reassembler.Feed(raw);
        if (_reassembler.NeedsContinue && _opSts != null)
        {
            _ = WriteCharAsync(_opSts, BoardProtocol.ContinueCommand.ToArray());
            return;
        }
        if (frame != null)
        {
            _pending?.TrySetResult(frame.Value);
        }
    }
    else if (uuid.Equals(BoardUuids.BtnSts.ToString(), StringComparison.OrdinalIgnoreCase))
    {
        if (raw.Any(b => b != 0))
        {
            Log.Info(Tag, "DropMix button pressed!");
            DropMixButtonPressed?.Invoke();
        }
    }
}

public void Dispose()
{
    _disposed = true;
    _manualDisconnect = true;
    try { _pollCts?.Cancel(); } catch { }
    StopScan();
    var g = _gatt;
    _gatt = null;
    try { g?.Disconnect(); } catch { }
    try { g?.Close(); } catch { }
}

private sealed class BoardScanCallback : ScanCallback
{
    private readonly AndroidDropMixBoard _owner;
    public BoardScanCallback(AndroidDropMixBoard owner) => _owner = owner;

    public override void OnScanResult(ScanCallbackType callbackType, ScanResult? result)
    {
        var dev = result?.Device;
        if (dev == null) return;

        string devName = "";
        try { devName = dev.Name ?? ""; } catch { }
        var name = !string.IsNullOrEmpty(devName) ? devName : (result?.ScanRecord?.DeviceName ?? "");
        var uuids = result?.ScanRecord?.ServiceUuids;
        bool hasUuid = uuids != null && uuids.Any(u => u.Equals(BoardServiceParcel));
        bool hasName = name.StartsWith(BoardUuids.NamePrefix, StringComparison.OrdinalIgnoreCase);

        if (hasUuid || hasName)
            _owner.OnDeviceFound(dev, result!.Rssi);
    }

    public override void OnBatchScanResults(IList<ScanResult>? results)
    {
        if (results == null) return;
        foreach (var r in results) OnScanResult(ScanCallbackType.AllMatches, r);
    }

    public override void OnScanFailed(ScanFailure errorCode)
    {
        Log.Error(Tag, $"Scan failed: {errorCode}");
        _owner._scanning = false;
        _owner.StateChanged?.Invoke("failed");
    }
}

private sealed class BoardGattCallback : BluetoothGattCallback
{
    private readonly AndroidDropMixBoard _owner;
    private readonly Queue<BluetoothGattCharacteristic> _subQueue = new();

    public BoardGattCallback(AndroidDropMixBoard owner) => _owner = owner;

    public override void OnConnectionStateChange(BluetoothGatt? gatt, GattStatus status, ProfileState newState)
    {
        Log.Info(Tag, $"GATT state={newState} status={status}");
        if (newState == ProfileState.Connected && gatt != null)
        {
            gatt.RequestConnectionPriority(GattConnectionPriority.High);
            gatt.RequestMtu(247);
        }
        else if (newState == ProfileState.Disconnected)
        {
            _owner._pollCts?.Cancel();
            try { gatt?.Close(); } catch { }
            _owner._gatt = null;
            _owner._connecting = false;
            if (!_owner._manualDisconnect)
            {
                _owner.Disconnected?.Invoke();
                if (!_owner._disposed) _owner.StartScan();
            }
            else
            {
                _owner.StateChanged?.Invoke("disconnected");
            }
        }
    }

    public override void OnMtuChanged(BluetoothGatt? gatt, int mtu, GattStatus status)
    {
        Log.Info(Tag, $"MTU changed to {mtu} status={status}");
        gatt?.DiscoverServices();
    }

    public override void OnServicesDiscovered(BluetoothGatt? gatt, GattStatus status)
    {
        Log.Info(Tag, $"Services discovered: status={status}");
        if (gatt == null || status != GattStatus.Success)
        {
            _owner.StateChanged?.Invoke("failed");
            return;
        }

        var svc = gatt.GetService(UUID.FromString(BoardUuids.Service.ToString()));
        if (svc == null)
        {
            Log.Error(Tag, "DropMix GATT service not found on device.");
            _owner.StateChanged?.Invoke("failed");
            return;
        }

        _owner._reqOp      = svc.GetCharacteristic(UUID.FromString(BoardUuids.ReqOp.ToString()));
        _owner._dataTx     = svc.GetCharacteristic(UUID.FromString(BoardUuids.DataTx.ToString()));
        _owner._opSts      = svc.GetCharacteristic(UUID.FromString(BoardUuids.OpSts.ToString()));
        _owner._btnSts     = svc.GetCharacteristic(UUID.FromString(BoardUuids.BtnSts.ToString()));
        _owner._imdLed     = svc.GetCharacteristic(UUID.FromString(BoardUuids.ImdLed.ToString()));
        _owner._ledBrtSeq  = svc.GetCharacteristic(UUID.FromString(BoardUuids.LedBrtSeq.ToString()));
        _owner._ledTime    = svc.GetCharacteristic(UUID.FromString(BoardUuids.LedTime.ToString()));
        var batSvc = gatt.GetService(UUID.FromString(BoardUuids.BatteryService.ToString()));
        _owner._battery = batSvc?.GetCharacteristic(UUID.FromString(BoardUuids.BatteryLevel.ToString()));
        Log.Info(Tag, $"LED chars imd={_owner._imdLed != null} brt={_owner._ledBrtSeq != null} time={_owner._ledTime != null} bat={_owner._battery != null}");

        _subQueue.Clear();
        foreach (var ch in new[] { _owner._dataTx, _owner._opSts, _owner._btnSts })
            if (ch != null) _subQueue.Enqueue(ch);

        SubscribeNext(gatt);
    }

    private void SubscribeNext(BluetoothGatt gatt)
    {
        if (_subQueue.Count == 0)
        {
            gatt.RequestConnectionPriority(GattConnectionPriority.High);
            Log.Info(Tag, "Board ready and subscribed!");
            _owner.DeviceName = gatt.Device?.Name ?? "DropMix";
            _owner.Connected?.Invoke(_owner.DeviceName);
            _owner.StartPolling();
            return;
        }

        var ch = _subQueue.Dequeue();
        gatt.SetCharacteristicNotification(ch, true);
        var cccd = ch.GetDescriptor(CccdUuid);
        if (cccd != null)
        {
            byte[] val = ch.Properties.HasFlag(GattProperty.Notify)
                ? BluetoothGattDescriptor.EnableNotificationValue!.ToArray()
                : BluetoothGattDescriptor.EnableIndicationValue!.ToArray();
            cccd.SetValue(val);
            gatt.WriteDescriptor(cccd);
        }
        else
        {
            SubscribeNext(gatt);
        }
    }

    public override void OnDescriptorWrite(BluetoothGatt? gatt, BluetoothGattDescriptor? descriptor, GattStatus status)
    {
        if (gatt != null) SubscribeNext(gatt);
    }

    public override void OnCharacteristicWrite(BluetoothGatt? gatt, BluetoothGattCharacteristic? characteristic, GattStatus status)
    {
        if (status != GattStatus.Success)
            Log.Warn(Tag, $"Char write {characteristic?.Uuid} status={status}");
        _owner._writeTcs?.TrySetResult(status == GattStatus.Success);
    }

    public override void OnCharacteristicRead(BluetoothGatt? gatt, BluetoothGattCharacteristic? characteristic, GattStatus status)
    {
        _owner._readTcs?.TrySetResult(status == GattStatus.Success ? characteristic?.GetValue() : null);
    }

    public override void OnCharacteristicRead(BluetoothGatt gatt, BluetoothGattCharacteristic characteristic, byte[] value, GattStatus status)
    {
        _owner._readTcs?.TrySetResult(status == GattStatus.Success ? value : null);
    }

    public override void OnCharacteristicChanged(BluetoothGatt? gatt, BluetoothGattCharacteristic? characteristic)
    {
        var val = characteristic?.GetValue();
        if (characteristic != null && val != null) _owner.HandleNotify(characteristic, val);
    }

    public override void OnCharacteristicChanged(BluetoothGatt gatt, BluetoothGattCharacteristic characteristic, byte[] value)
    {
        _owner.HandleNotify(characteristic, value);
    }
}
}

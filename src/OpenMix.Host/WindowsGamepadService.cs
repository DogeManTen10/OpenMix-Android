using System.Runtime.InteropServices;
using System.Text;
using Microsoft.Win32.SafeHandles;

namespace OpenMix.Host;

/// <summary>
/// Native Windows controller engine supporting PS5 DualSense / DualSense Edge / DualShock 4 over BOTH USB & Bluetooth
/// (direct Win32 HID — works reliably even when WebView2's Gamepad API misses or mis-maps DualSense!) plus native
/// XInput for Xbox controllers (and Steam Input / DS4Windows virtual pads), including native dual-motor rumble.
/// </summary>
internal sealed class WindowsGamepadService : IDisposable
{
    private const ushort SonyVid = 0x054C;
    private static readonly ushort[] SonyPids = { 0x0CE6, 0x0DF2, 0x09CC, 0x05C4 }; // DualSense, DualSense Edge, DS4 v2, DS4 v1

    private readonly CancellationTokenSource _cts = new();
    private readonly object _lock = new();
    private readonly Thread _thread;

    private bool _connected;
    private string _kind = "xbox";
    private string _name = "";
    private readonly bool[] _buttons = new bool[16];
    private readonly float[] _triggers = new float[2];
    private readonly float[] _axes = new float[4];
    private bool _touchActive;
    private float _touchX;
    private float _touchY;
    private float _touchVx;
    private bool _touchPressed;
    private int _touchFingers;
    private long _lastTouchSampleMs;
    private long _seq;

    // Native rumble + DualSense / DS4 lightbar & player LED state
    private byte _rumbleStrong;
    private byte _rumbleWeak;
    private long _rumbleUntilMs;
    private byte _reactiveStrong;
    private byte _reactiveWeak;
    private long _reactiveUntilMs;
    private long _riserStartMs;
    private int _riserDurationMs;
    private float _riserIntensity = 1f;

    private byte _ledR = 0;
    private byte _ledG = 185;
    private byte _ledB = 255;
    private byte _playerLeds = 0x04; // center LED on idle
    // DualSense Adaptive Trigger effect blocks (11 bytes each: [0]=mode, [1..10]=params)
    private readonly byte[] _trigL = new byte[11];
    private readonly byte[] _trigR = new byte[11];
    private bool _trigDirty;
    private bool _ledInitPending;
    private bool _outputDirty;
    private long _lastOutputSentMs;
    private byte _btOutputSeq;
    private byte _lastSentStrong, _lastSentWeak, _lastSentR, _lastSentG, _lastSentB, _lastSentPlayerLeds;

    private bool _isDualSense;
    private bool _isBluetooth;
    private int _xinputUser = -1;
    private SafeFileHandle? _hidHandle;
    private int _hidOutLen;

    public bool IsConnected { get { lock (_lock) return _connected; } }
    public bool IsSony { get { lock (_lock) return _connected && _kind == "ps"; } }
    public bool IsDualSense { get { lock (_lock) return _connected && _isDualSense; } }

    public WindowsGamepadService()
    {
        _thread = new Thread(RunLoop) { IsBackground = true, Name = "OpenMix.WindowsGamepad" };
        _thread.Start();
    }

    public object GetState()
    {
        lock (_lock)
        {
            return new
            {
                connected = _connected,
                kind = _kind,
                name = _name,
                isDualSense = _isDualSense,
                buttons = (bool[])_buttons.Clone(),
                triggers = (float[])_triggers.Clone(),
                axes = (float[])_axes.Clone(),
                touch = new
                {
                    active = _touchActive,
                    x = _touchX,
                    y = _touchY,
                    vx = _touchVx,
                    pressed = _touchPressed,
                    fingers = _touchFingers,
                },
                seq = _seq,
            };
        }
    }

    public void Rumble(float strong, float weak, int durationMs)
    {
        lock (_lock)
        {
            if (!_connected) return;
            byte s = (byte)Math.Clamp((int)MathF.Round(strong * 255f), 0, 255);
            byte w = (byte)Math.Clamp((int)MathF.Round(weak * 255f), 0, 255);
            long until = Environment.TickCount64 + Math.Clamp(durationMs, 20, 400);
            // Keep whichever impulse is stronger if overlapping
            if (until > _rumbleUntilMs || s >= _rumbleStrong) _rumbleStrong = Math.Max(s, _rumbleUntilMs > Environment.TickCount64 ? _rumbleStrong : (byte)0);
            else _rumbleStrong = s;
            if (until > _rumbleUntilMs || w >= _rumbleWeak) _rumbleWeak = Math.Max(w, _rumbleUntilMs > Environment.TickCount64 ? _rumbleWeak : (byte)0);
            else _rumbleWeak = w;
            _rumbleUntilMs = Math.Max(_rumbleUntilMs, until);
            _outputDirty = true;
        }
    }

    /// <summary>Sets short-lived continuous audio/FX reactive rumble (auto-decays if not refreshed).</summary>
    public void SetReactiveRumble(float strong, float weak, int holdMs = 130)
    {
        lock (_lock)
        {
            if (!_connected) return;
            byte s = (byte)Math.Clamp((int)MathF.Round(strong * 255f), 0, 255);
            byte w = (byte)Math.Clamp((int)MathF.Round(weak * 255f), 0, 255);
            _reactiveStrong = s;
            _reactiveWeak = w;
            _reactiveUntilMs = (s > 0 || w > 0) ? Environment.TickCount64 + Math.Clamp(holdMs, 40, 300) : 0;
            _outputDirty = true;
        }
    }

    /// <summary>Triggers a rising DropMix transition swell that slams into a heavy bass drop thump.</summary>
    public void TriggerDropMixRiser(int durationMs = 1150, float intensity = 1f)
    {
        lock (_lock)
        {
            if (!_connected || intensity <= 0.01f) return;
            _riserStartMs = Environment.TickCount64;
            _riserDurationMs = Math.Clamp(durationMs, 400, 2200);
            _riserIntensity = Math.Clamp(intensity, 0.1f, 1f);
            _outputDirty = true;
        }
    }

    /// <summary>Sets DualSense / DualShock 4 RGB lightbar and DualSense 5-LED slot strip (bits 0..4 = slots 1..5).</summary>
    public void SetLightbar(byte r, byte g, byte b, byte playerLedsMask = 0x04)
    {
        lock (_lock)
        {
            if (!_connected) return;
            byte pMask = (byte)(playerLedsMask & 0x1F);
            if (_ledR == r && _ledG == g && _ledB == b && _playerLeds == pMask) return;
            _ledR = r;
            _ledG = g;
            _ledB = b;
            _playerLeds = pMask;
            _outputDirty = true;
        }
    }

    /// <summary>
    /// Programs PS5 DualSense L2 / R2 Adaptive Trigger resistance profiles.
    /// Modes: "off" (0x05 release), "click" (0x02 crisp detent), "fader" (0x01 weighted resistance), "fx" (0x06 vibration pulse).
    /// </summary>
    public void SetAdaptiveTriggers(string leftProfile, string rightProfile)
    {
        lock (_lock)
        {
            if (!_connected || !_isDualSense) return;
            var nl = BuildTriggerBlock(leftProfile);
            var nr = BuildTriggerBlock(rightProfile);
            bool diff = false;
            for (int i = 0; i < 11; i++)
            {
                if (_trigL[i] != nl[i] || _trigR[i] != nr[i]) { diff = true; break; }
            }
            if (!diff) return;
            Array.Copy(nl, _trigL, 11);
            Array.Copy(nr, _trigR, 11);
            _trigDirty = true;
            _outputDirty = true;
        }
    }

    private static byte[] BuildTriggerBlock(string? profile)
    {
        var b = new byte[11];
        switch ((profile ?? "off").Trim().ToLowerInvariant())
        {
            case "click": // Crisp weapon/detent snap (Digital Cards filters, DropHero lanes)
                b[0] = 0x02;
                b[1] = 0x24; // start
                b[2] = 0x62; // snap/end
                b[3] = 0xB8; // crisp force
                break;
            case "fader": // Smooth weighted DJ fader resistance (Studio volume control)
                b[0] = 0x01;
                b[1] = 0x1A; // start early
                b[2] = 0x9C; // medium-firm smooth tension
                break;
            case "fx": // Tactile vibration buzz when pulling L2/R2 FX pads
                b[0] = 0x06;
                b[1] = 0x24; // freq (~36Hz)
                b[2] = 0x34; // amplitude
                b[3] = 0x20; // start pos
                break;
            default: // Cleanly withdraw actuator back to resting idle state
                b[0] = 0x05;
                break;
        }
        return b;
    }

    public void Dispose()
    {
        // Best-effort zero rumble, release adaptive triggers & calm lightbar before closing handle
        try
        {
            lock (_lock)
            {
                _rumbleStrong = 0; _rumbleWeak = 0; _rumbleUntilMs = 0;
                _reactiveStrong = 0; _reactiveWeak = 0; _reactiveUntilMs = 0;
                _riserStartMs = 0;
                _ledR = 0; _ledG = 90; _ledB = 180; _playerLeds = 0x04;
                Array.Clear(_trigL); _trigL[0] = 0x05;
                Array.Clear(_trigR); _trigR[0] = 0x05;
                _trigDirty = true;
                _outputDirty = true;
            }
            TickOutput(forceImmediate: true);
        }
        catch { }
        _cts.Cancel();
        try { _hidHandle?.Dispose(); } catch { }
        try { _thread.Join(400); } catch { }
        _cts.Dispose();
    }

    private void RunLoop()
    {
        var token = _cts.Token;
        long nextScanMs = 0;
        var hidBuf = new byte[128];

        while (!token.IsCancellationRequested)
        {
            try
            {
                // 1) If we have an open Sony HID handle (DualSense / DS4), read it at ~120Hz
                if (_hidHandle is { IsInvalid: false, IsClosed: false } h)
                {
                    if (ReadHidReport(h, hidBuf, out int read))
                    {
                        if (read >= 10) ParseSonyReport(hidBuf, read);
                        TickOutput();
                        Thread.Sleep(4);
                        continue;
                    }
                    else
                    {
                        // Controller unplugged or powered off
                        CloseHid();
                        SetDisconnected();
                        nextScanMs = Environment.TickCount64 + 600;
                    }
                }

                // 2) Try XInput (Xbox / Steam Input / DS4Windows) if active or during scan
                if (_xinputUser >= 0)
                {
                    if (PollXInput(_xinputUser))
                    {
                        TickOutput();
                        Thread.Sleep(10);
                        continue;
                    }
                    _xinputUser = -1;
                    SetDisconnected();
                    nextScanMs = Environment.TickCount64 + 600;
                }

                // 3) Idle discovery scan every ~900ms (near-zero CPU)
                long now = Environment.TickCount64;
                if (now >= nextScanMs)
                {
                    nextScanMs = now + 900;
                    if (TryOpenSonyHid())
                    {
                        continue;
                    }
                    for (int u = 0; u < 4; u++)
                    {
                        if (PollXInput(u))
                        {
                            _xinputUser = u;
                            break;
                        }
                    }
                }

                Thread.Sleep(50);
            }
            catch
            {
                CloseHid();
                _xinputUser = -1;
                SetDisconnected();
                Thread.Sleep(500);
            }
        }

        CloseHid();
    }

    private void CloseHid()
    {
        try { _hidHandle?.Dispose(); } catch { }
        _hidHandle = null;
        _hidOutLen = 0;
    }

    private void SetDisconnected()
    {
        lock (_lock)
        {
            if (!_connected) return;
            _connected = false;
            _name = "";
            Array.Clear(_buttons);
            Array.Clear(_triggers);
            Array.Clear(_axes);
            _touchActive = false;
            _touchVx = 0f;
            _touchPressed = false;
            _touchFingers = 0;
            _seq++;
        }
    }

    private bool TryOpenSonyHid()
    {
        HidD_GetHidGuid(out Guid hidGuid);
        IntPtr devInfo = SetupDiGetClassDevs(ref hidGuid, IntPtr.Zero, IntPtr.Zero, DIGCF_PRESENT | DIGCF_DEVICEINTERFACE);
        if (devInfo == IntPtr.Zero || devInfo == new IntPtr(-1)) return false;

        try
        {
            var iface = new SP_DEVICE_INTERFACE_DATA { cbSize = (uint)Marshal.SizeOf<SP_DEVICE_INTERFACE_DATA>() };
            for (uint idx = 0; SetupDiEnumDeviceInterfaces(devInfo, IntPtr.Zero, ref hidGuid, idx, ref iface); idx++)
            {
                SetupDiGetDeviceInterfaceDetail(devInfo, ref iface, IntPtr.Zero, 0, out uint reqSize, IntPtr.Zero);
                if (reqSize == 0 || reqSize > 4096) continue;

                IntPtr detailBuf = Marshal.AllocHGlobal((int)reqSize);
                try
                {
                    Marshal.WriteInt32(detailBuf, IntPtr.Size == 8 ? 8 : 6);
                    if (!SetupDiGetDeviceInterfaceDetail(devInfo, ref iface, detailBuf, reqSize, out _, IntPtr.Zero))
                        continue;

                    string path = Marshal.PtrToStringUni(IntPtr.Add(detailBuf, 4)) ?? "";
                    if (string.IsNullOrEmpty(path)) continue;
                    // Quick filter before opening handle
                    if (!path.Contains("vid_054c", StringComparison.OrdinalIgnoreCase)) continue;

                    var handle = CreateFile(path, GENERIC_READ | GENERIC_WRITE, FILE_SHARE_READ | FILE_SHARE_WRITE,
                        IntPtr.Zero, OPEN_EXISTING, FILE_FLAG_OVERLAPPED, IntPtr.Zero);
                    if (handle.IsInvalid)
                    {
                        handle = CreateFile(path, GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_WRITE,
                            IntPtr.Zero, OPEN_EXISTING, FILE_FLAG_OVERLAPPED, IntPtr.Zero);
                    }
                    if (handle.IsInvalid) continue;

                    var attrs = new HIDD_ATTRIBUTES { Size = Marshal.SizeOf<HIDD_ATTRIBUTES>() };
                    if (!HidD_GetAttributes(handle, ref attrs) || attrs.VendorID != SonyVid || !SonyPids.Contains(attrs.ProductID))
                    {
                        handle.Dispose();
                        continue;
                    }

                    int inLen = 64, outLen = 48;
                    if (HidD_GetPreparsedData(handle, out IntPtr ppd))
                    {
                        try
                        {
                            if (HidP_GetCaps(ppd, out HIDP_CAPS caps) == HIDP_STATUS_SUCCESS)
                            {
                                // Only bind the actual gamepad top-level collection (UsagePage=1 Generic Desktop, Usage=5 Game Pad)
                                if (caps.UsagePage != 0x01 || (caps.Usage != 0x05 && caps.Usage != 0x04))
                                {
                                    handle.Dispose();
                                    continue;
                                }
                                inLen = caps.InputReportByteLength;
                                outLen = caps.OutputReportByteLength;
                            }
                        }
                        finally { HidD_FreePreparsedData(ppd); }
                    }

                    bool isDs = attrs.ProductID is 0x0CE6 or 0x0DF2;
                    bool isBt = inLen >= 78 || path.Contains("bth", StringComparison.OrdinalIgnoreCase) || path.Contains("{00001124", StringComparison.OrdinalIgnoreCase);

                    // For DualSense Bluetooth, reading calibration Feature Report 0x05 switches the pad into full 0x31 report mode (enables rumble too!)
                    if (isDs && isBt)
                    {
                        try
                        {
                            var feat = new byte[41];
                            feat[0] = 0x05;
                            HidD_GetFeature(handle, feat, feat.Length);
                        }
                        catch { }
                    }

                    _hidHandle = handle;
                    _hidOutLen = outLen;
                    _isDualSense = isDs;
                    _isBluetooth = isBt;
                    string label = attrs.ProductID switch
                    {
                        0x0DF2 => "PS5 DualSense Edge",
                        0x0CE6 => "PS5 DualSense",
                        _ => "PS4 DualShock 4",
                    };
                    lock (_lock)
                    {
                        _connected = true;
                        _kind = "ps";
                        _name = label + (isBt ? " (BT)" : " (USB)");
                        _ledInitPending = true;
                        _outputDirty = true;
                        _btOutputSeq = 0;
                        _lastOutputSentMs = 0;
                        _seq++;
                    }
                    Console.WriteLine($"gamepad: connected native HID -> {label} ({(isBt ? "Bluetooth" : "USB")}, in={inLen}, out={outLen})");
                    return true;
                }
                finally { Marshal.FreeHGlobal(detailBuf); }
            }
        }
        finally { SetupDiDestroyDeviceInfoList(devInfo); }

        return false;
    }

    private bool ReadHidReport(SafeFileHandle handle, byte[] buf, out int bytesRead)
    {
        bytesRead = 0;
        using var ev = new ManualResetEvent(false);
        var ov = new NativeOverlapped { EventHandle = ev.SafeWaitHandle.DangerousGetHandle() };
        bool ok = ReadFile(handle, buf, (uint)buf.Length, out uint readNow, ref ov);
        if (ok)
        {
            bytesRead = (int)readNow;
            return true;
        }
        int err = Marshal.GetLastWin32Error();
        if (err != ERROR_IO_PENDING) return false;

        if (!ev.WaitOne(25))
        {
            CancelIoEx(handle, ref ov);
            // Timeout waiting for next report (pad idle over BT) — still connected!
            return true;
        }
        if (GetOverlappedResult(handle, ref ov, out uint readAsync, false))
        {
            bytesRead = (int)readAsync;
            return true;
        }
        return false;
    }

    private void ParseSonyReport(byte[] b, int len)
    {
        byte rid = b[0];
        float lx, ly, rx, ry, lt, rt;
        byte btn1, btn2;
        bool tpActive = false, tpPressed = false;
        float tpX = 0.5f, tpY = 0.5f;
        int tpFingers = 0;

        static bool DecodeTouchPoint(byte[] buf, int off, out float nx, out float ny)
        {
            nx = 0.5f; ny = 0.5f;
            if (off + 3 >= buf.Length) return false;
            if ((buf[off] & 0x80) != 0) return false; // bit 7 set = inactive
            int rawX = buf[off + 1] | ((buf[off + 2] & 0x0F) << 8);
            int rawY = ((buf[off + 2] >> 4) & 0x0F) | (buf[off + 3] << 4);
            nx = Math.Clamp(rawX / 1919f, 0f, 1f);
            ny = Math.Clamp(rawY / 1079f, 0f, 1f);
            return true;
        }

        if (_isDualSense)
        {
            if (rid == 0x01 && len >= 64)
            {
                // DualSense USB full report (64 bytes)
                lx = NormAxis(b[1]); ly = NormAxis(b[2]);
                rx = NormAxis(b[3]); ry = NormAxis(b[4]);
                lt = b[5] / 255f; rt = b[6] / 255f;
                btn1 = b[8]; btn2 = b[9];
                tpPressed = (b[10] & 0x02) != 0;
                bool p0 = DecodeTouchPoint(b, 33, out float x0, out float y0);
                bool p1 = DecodeTouchPoint(b, 37, out float x1, out float y1);
                if (p0) { tpActive = true; tpX = x0; tpY = y0; tpFingers++; }
                if (p1) { if (!p0) { tpActive = true; tpX = x1; tpY = y1; } tpFingers++; }
            }
            else if (rid == 0x31 && len >= 14)
            {
                // DualSense Bluetooth full report (78 bytes; offset +1 from USB)
                lx = NormAxis(b[2]); ly = NormAxis(b[3]);
                rx = NormAxis(b[4]); ry = NormAxis(b[5]);
                lt = b[6] / 255f; rt = b[7] / 255f;
                btn1 = b[9]; btn2 = b[10];
                tpPressed = (b[11] & 0x02) != 0;
                if (len >= 42)
                {
                    bool p0 = DecodeTouchPoint(b, 34, out float x0, out float y0);
                    bool p1 = DecodeTouchPoint(b, 38, out float x1, out float y1);
                    if (p0) { tpActive = true; tpX = x0; tpY = y0; tpFingers++; }
                    if (p1) { if (!p0) { tpActive = true; tpX = x1; tpY = y1; } tpFingers++; }
                }
            }
            else if (rid == 0x01 && len >= 10)
            {
                // DualSense Bluetooth basic HID report (10 bytes)
                lx = NormAxis(b[1]); ly = NormAxis(b[2]);
                rx = NormAxis(b[3]); ry = NormAxis(b[4]);
                btn1 = b[5]; btn2 = b[6];
                lt = b[8] / 255f; rt = b[9] / 255f;
            }
            else return;
        }
        else
        {
            // DualShock 4 USB (0x01) or Bluetooth (0x11)
            int off = (rid == 0x11 && len >= 14) ? 2 : 0;
            if (len < 10 + off) return;
            lx = NormAxis(b[1 + off]); ly = NormAxis(b[2 + off]);
            rx = NormAxis(b[3 + off]); ry = NormAxis(b[4 + off]);
            btn1 = b[5 + off]; btn2 = b[6 + off];
            lt = b[8 + off] / 255f; rt = b[9 + off] / 255f;
            tpPressed = (b[7 + off] & 0x02) != 0;
            if (len >= 43 + off)
            {
                bool p0 = DecodeTouchPoint(b, 35 + off, out float x0, out float y0);
                bool p1 = DecodeTouchPoint(b, 39 + off, out float x1, out float y1);
                if (p0) { tpActive = true; tpX = x0; tpY = y0; tpFingers++; }
                if (p1) { if (!p0) { tpActive = true; tpX = x1; tpY = y1; } tpFingers++; }
            }
        }

        int dpad = btn1 & 0x0F;
        bool dUp = dpad is 0 or 1 or 7;
        bool dRight = dpad is 1 or 2 or 3;
        bool dDown = dpad is 3 or 4 or 5;
        bool dLeft = dpad is 5 or 6 or 7;

        bool square = (btn1 & 0x10) != 0;
        bool cross = (btn1 & 0x20) != 0;
        bool circle = (btn1 & 0x40) != 0;
        bool triangle = (btn1 & 0x80) != 0;

        bool l1 = (btn2 & 0x01) != 0;
        bool r1 = (btn2 & 0x02) != 0;
        bool l2b = (btn2 & 0x04) != 0 || lt > 0.35f;
        bool r2b = (btn2 & 0x08) != 0 || rt > 0.35f;
        bool create = (btn2 & 0x10) != 0;
        bool options = (btn2 & 0x20) != 0;
        bool l3 = (btn2 & 0x40) != 0;
        bool r3 = (btn2 & 0x80) != 0;

        lock (_lock)
        {
            _connected = true;
            _kind = "ps";
            // Standard W3C gamepad button layout
            _buttons[0] = cross;
            _buttons[1] = circle;
            _buttons[2] = square;
            _buttons[3] = triangle;
            _buttons[4] = l1;
            _buttons[5] = r1;
            _buttons[6] = l2b;
            _buttons[7] = r2b;
            _buttons[8] = create;
            _buttons[9] = options;
            _buttons[10] = l3;
            _buttons[11] = r3;
            _buttons[12] = dUp;
            _buttons[13] = dDown;
            _buttons[14] = dLeft;
            _buttons[15] = dRight;

            _triggers[0] = lt;
            _triggers[1] = rt;
            _axes[0] = ApplyDeadzone(lx);
            _axes[1] = ApplyDeadzone(ly);
            _axes[2] = ApplyDeadzone(rx);
            _axes[3] = ApplyDeadzone(ry);

            long nowMs = Environment.TickCount64;
            if (tpActive)
            {
                if (_touchActive && nowMs > _lastTouchSampleMs)
                {
                    float dtSec = Math.Clamp((nowMs - _lastTouchSampleMs) / 1000f, 0.004f, 0.1f);
                    float instVx = (tpX - _touchX) / dtSec;
                    _touchVx = _touchVx * 0.65f + instVx * 0.35f;
                }
                else _touchVx = 0f;
                _touchX = tpX;
                _touchY = tpY;
                _lastTouchSampleMs = nowMs;
            }
            else
            {
                _touchVx *= 0.5f;
            }
            _touchActive = tpActive;
            _touchPressed = tpPressed;
            _touchFingers = tpFingers;
            _seq++;
        }
    }

    private bool PollXInput(int userIndex)
    {
        if (XInputGetState(userIndex, out XINPUT_STATE st) != 0) return false;
        var gp = st.Gamepad;
        ushort w = gp.wButtons;

        float lx = ApplyDeadzone(gp.sThumbLX / 32767f);
        float ly = ApplyDeadzone(-gp.sThumbLY / 32767f); // invert to match browser Y-down convention
        float rx = ApplyDeadzone(gp.sThumbRX / 32767f);
        float ry = ApplyDeadzone(-gp.sThumbRY / 32767f);
        float lt = gp.bLeftTrigger / 255f;
        float rt = gp.bRightTrigger / 255f;

        lock (_lock)
        {
            bool wasConn = _connected;
            _connected = true;
            _kind = "xbox";
            _name = "Xbox Controller";
            _buttons[0] = (w & 0x1000) != 0; // A
            _buttons[1] = (w & 0x2000) != 0; // B
            _buttons[2] = (w & 0x4000) != 0; // X
            _buttons[3] = (w & 0x8000) != 0; // Y
            _buttons[4] = (w & 0x0100) != 0; // LB
            _buttons[5] = (w & 0x0200) != 0; // RB
            _buttons[6] = lt > 0.35f;
            _buttons[7] = rt > 0.35f;
            _buttons[8] = (w & 0x0020) != 0; // View/Back
            _buttons[9] = (w & 0x0010) != 0; // Menu/Start
            _buttons[10] = (w & 0x0040) != 0; // L3
            _buttons[11] = (w & 0x0080) != 0; // R3
            _buttons[12] = (w & 0x0001) != 0; // D-Up
            _buttons[13] = (w & 0x0002) != 0; // D-Down
            _buttons[14] = (w & 0x0004) != 0; // D-Left
            _buttons[15] = (w & 0x0008) != 0; // D-Right
            _triggers[0] = lt;
            _triggers[1] = rt;
            _axes[0] = lx;
            _axes[1] = ly;
            _axes[2] = rx;
            _axes[3] = ry;
            _seq++;
            if (!wasConn) Console.WriteLine($"gamepad: connected native XInput slot {userIndex}");
        }
        return true;
    }

    private void TickOutput(bool forceImmediate = false)
    {
        byte strong, weak, r, g, b, pLeds;
        bool send = false;
        bool initLeds = false;
        bool sendTrig = false;
        byte[]? trigLCopy = null, trigRCopy = null;
        long now = Environment.TickCount64;

        lock (_lock)
        {
            if (_rumbleUntilMs > 0 && now >= _rumbleUntilMs)
            {
                _rumbleUntilMs = 0;
                _rumbleStrong = 0;
                _rumbleWeak = 0;
                _outputDirty = true;
            }
            if (_reactiveUntilMs > 0 && now >= _reactiveUntilMs)
            {
                _reactiveUntilMs = 0;
                _reactiveStrong = 0;
                _reactiveWeak = 0;
                _outputDirty = true;
            }

            // Optional DropMix riser -> bass drop haptic envelope
            byte envStrong = 0, envWeak = 0;
            if (_riserStartMs > 0)
            {
                long elapsed = now - _riserStartMs;
                int dur = Math.Max(400, _riserDurationMs);
                int dropEnd = dur + 220;
                if (elapsed < dur)
                {
                    float t = Math.Clamp((float)elapsed / dur, 0f, 1f);
                    // Rising crisp buzz + gradual low rumble swell
                    envWeak = (byte)Math.Clamp((int)MathF.Round((0.15f + 0.75f * t * t) * _riserIntensity * 255f), 0, 255);
                    envStrong = (byte)Math.Clamp((int)MathF.Round((0.06f + 0.35f * t * t) * _riserIntensity * 255f), 0, 255);
                    _outputDirty = true;
                }
                else if (elapsed < dropEnd)
                {
                    // Big bass drop slam!
                    float decay = 1f - Math.Clamp((float)(elapsed - dur) / 220f, 0f, 1f);
                    envStrong = (byte)Math.Clamp((int)MathF.Round((0.45f + 0.55f * decay) * _riserIntensity * 255f), 0, 255);
                    envWeak = (byte)Math.Clamp((int)MathF.Round(0.45f * decay * _riserIntensity * 255f), 0, 255);
                    _outputDirty = true;
                }
                else
                {
                    _riserStartMs = 0;
                    _outputDirty = true;
                }
            }

            strong = Math.Max(Math.Max(_rumbleStrong, _reactiveStrong), envStrong);
            weak = Math.Max(Math.Max(_rumbleWeak, _reactiveWeak), envWeak);
            r = _ledR;
            g = _ledG;
            b = _ledB;
            pLeds = _playerLeds;

            bool rumbleChanged = strong != _lastSentStrong || weak != _lastSentWeak;
            bool ledChanged = r != _lastSentR || g != _lastSentG || b != _lastSentB || pLeds != _lastSentPlayerLeds;

            // Rate-limit pure LED animations (~33Hz on BT, ~50Hz on USB) so Bluetooth never chokes; flush rumble/triggers immediately!
            int minLedGap = _isBluetooth ? 30 : 18;
            if (forceImmediate || _ledInitPending || _trigDirty || rumbleChanged || (ledChanged && (now - _lastOutputSentMs >= minLedGap)))
            {
                if (_outputDirty || _ledInitPending || _trigDirty || rumbleChanged || ledChanged)
                {
                    send = true;
                    initLeds = _ledInitPending;
                    _ledInitPending = false;
                    sendTrig = _trigDirty;
                    if (_trigDirty)
                    {
                        trigLCopy = (byte[])_trigL.Clone();
                        trigRCopy = (byte[])_trigR.Clone();
                        _trigDirty = false;
                    }
                    _outputDirty = false;
                    _lastOutputSentMs = now;
                    _lastSentStrong = strong;
                    _lastSentWeak = weak;
                    _lastSentR = r;
                    _lastSentG = g;
                    _lastSentB = b;
                    _lastSentPlayerLeds = pLeds;
                }
            }
        }
        if (!send) return;

        if (_xinputUser >= 0)
        {
            var vib = new XINPUT_VIBRATION
            {
                wLeftMotorSpeed = (ushort)(strong * 257),
                wRightMotorSpeed = (ushort)(weak * 257),
            };
            try { XInputSetState(_xinputUser, ref vib); } catch { }
            return;
        }

        if (_hidHandle is { IsInvalid: false, IsClosed: false } h)
        {
            try
            {
                if (_isDualSense)
                {
                    SendDualSenseOutput(h, strong, weak, r, g, b, pLeds, initLeds, sendTrig ? trigLCopy : null, sendTrig ? trigRCopy : null);
                }
                else
                {
                    SendDualShock4Output(h, strong, weak, r, g, b);
                }
            }
            catch { }
        }
    }

    private void SendDualSenseOutput(SafeFileHandle h, byte strong, byte weak, byte r, byte g, byte b, byte playerLeds, bool initLeds, byte[]? trigL, byte[]? trigR)
    {
        // Linux hid-playstation.c struct dualsense_output_report_common (47 bytes):
        //   c+0:  valid_flag0 (0x01 compatible vibration | 0x02 haptics select | 0x04 R-trigger | 0x08 L-trigger)
        //   c+1:  valid_flag1 (0x04 lightbar control | 0x10 player LEDs control)
        //   c+2:  motor_right (weak/high-freq)
        //   c+3:  motor_left  (strong/low-freq)
        //   c+10..20: right_trigger_effect (11 bytes)
        //   c+21..31: left_trigger_effect  (11 bytes)
        //   c+38: valid_flag2 (0x02 lightbar setup control enable)
        //   c+41: lightbar_setup (0x02 = release firmware blue fade -> immediate RGB)
        //   c+42: led_brightness (0x00 = High)
        //   c+43: player_leds (bits 0..4 = 5 white LEDs, bit 5 = 0x20 immediate no-fade)
        //   c+44: lightbar_red
        //   c+45: lightbar_green
        //   c+46: lightbar_blue
        if (!_isBluetooth)
        {
            var rep = new byte[Math.Max(48, _hidOutLen)];
            rep[0] = 0x02;
            FillDualSenseCommon(rep, 1, strong, weak, r, g, b, playerLeds, initLeds, trigL, trigR);
            WriteHidReport(h, rep);
        }
        else if (_hidOutLen >= 78)
        {
            // DualSense Bluetooth Enhanced Output Report 0x31 (78 bytes):
            //   [0] = 0x31, [1] = seq_tag ((seq << 4) | 0x00), [2] = 0x10 (DS_OUTPUT_TAG), [3..49] = common, [74..77] = CRC32
            var rep = new byte[78];
            rep[0] = 0x31;
            rep[1] = (byte)((_btOutputSeq++ & 0x0F) << 4);
            rep[2] = 0x10;
            FillDualSenseCommon(rep, 3, strong, weak, r, g, b, playerLeds, initLeds, trigL, trigR);
            uint crc = ComputeDualSenseBtCrc32(rep, 74);
            rep[74] = (byte)(crc & 0xFF);
            rep[75] = (byte)((crc >> 8) & 0xFF);
            rep[76] = (byte)((crc >> 16) & 0xFF);
            rep[77] = (byte)((crc >> 24) & 0xFF);
            WriteHidReport(h, rep);
        }
    }

    private static void FillDualSenseCommon(byte[] rep, int c, byte strong, byte weak, byte r, byte g, byte b, byte playerLeds, bool initLeds, byte[]? trigL, byte[]? trigR)
    {
        byte f0 = 0x03; // rumble emulation + motor flags
        if (trigR != null && trigR.Length == 11) { f0 |= 0x04; Array.Copy(trigR, 0, rep, c + 10, 11); }
        if (trigL != null && trigL.Length == 11) { f0 |= 0x08; Array.Copy(trigL, 0, rep, c + 21, 11); }
        rep[c + 0] = f0;
        rep[c + 1] = 0x14;  // 0x04 Lightbar control | 0x10 Player LEDs control
        rep[c + 2] = weak;  // Right (high-freq) motor
        rep[c + 3] = strong; // Left (low-freq) motor
        if (initLeds)
        {
            rep[c + 38] = 0x02; // DS_OUTPUT_VALID_FLAG2_LIGHTBAR_SETUP_CONTROL_ENABLE
            rep[c + 41] = 0x02; // DS_OUTPUT_LIGHTBAR_SETUP_LIGHT_OUT (cancel PS5 boot blue fade)
        }
        rep[c + 42] = 0x00; // High LED brightness
        rep[c + 43] = (byte)((playerLeds & 0x1F) | 0x20); // 5 slot LEDs + instant switch
        rep[c + 44] = r;
        rep[c + 45] = g;
        rep[c + 46] = b;
    }

    private void SendDualShock4Output(SafeFileHandle h, byte strong, byte weak, byte r, byte g, byte b)
    {
        if (!_isBluetooth)
        {
            var rep = new byte[Math.Max(32, _hidOutLen)];
            rep[0] = 0x05;
            rep[1] = 0x07; // rumble + lightbar flags
            rep[4] = weak;
            rep[5] = strong;
            rep[6] = r;
            rep[7] = g;
            rep[8] = b;
            WriteHidReport(h, rep);
        }
        else if (_hidOutLen >= 78)
        {
            var rep = new byte[78];
            rep[0] = 0x11;
            rep[1] = 0xC0; // HID + CRC
            rep[2] = 0x00;
            rep[3] = 0x07; // rumble + lightbar flags
            rep[6] = weak;
            rep[7] = strong;
            rep[8] = r;
            rep[9] = g;
            rep[10] = b;
            uint crc = ComputeDualSenseBtCrc32(rep, 74);
            rep[74] = (byte)(crc & 0xFF);
            rep[75] = (byte)((crc >> 8) & 0xFF);
            rep[76] = (byte)((crc >> 16) & 0xFF);
            rep[77] = (byte)((crc >> 24) & 0xFF);
            WriteHidReport(h, rep);
        }
    }

    private static void WriteHidReport(SafeFileHandle handle, byte[] rep)
    {
        using var ev = new ManualResetEvent(false);
        var ov = new NativeOverlapped { EventHandle = ev.SafeWaitHandle.DangerousGetHandle() };
        if (!WriteFile(handle, rep, (uint)rep.Length, out _, ref ov))
        {
            if (Marshal.GetLastWin32Error() == ERROR_IO_PENDING)
            {
                if (!ev.WaitOne(80)) CancelIoEx(handle, ref ov);
            }
        }
    }

    private static uint ComputeDualSenseBtCrc32(byte[] data, int len)
    {
        // DualSense BT output report CRC32 is seeded with prefix byte 0xA2
        uint crc = 0xFFFFFFFFu;
        crc = Crc32Step(crc, 0xA2);
        for (int i = 0; i < len; i++) crc = Crc32Step(crc, data[i]);
        return ~crc;
    }

    private static uint Crc32Step(uint crc, byte b)
    {
        crc ^= b;
        for (int i = 0; i < 8; i++)
            crc = (crc & 1) != 0 ? (crc >> 1) ^ 0xEDB88320u : (crc >> 1);
        return crc;
    }

    private static float NormAxis(byte v) => (v - 128f) / 127.5f;
    private static float ApplyDeadzone(float v) => MathF.Abs(v) < 0.08f ? 0f : Math.Clamp(v, -1f, 1f);

    // ---- Win32 P/Invoke ----
    private const uint DIGCF_PRESENT = 0x02;
    private const uint DIGCF_DEVICEINTERFACE = 0x10;
    private const uint GENERIC_READ = 0x80000000;
    private const uint GENERIC_WRITE = 0x40000000;
    private const uint FILE_SHARE_READ = 0x01;
    private const uint FILE_SHARE_WRITE = 0x02;
    private const uint OPEN_EXISTING = 3;
    private const uint FILE_FLAG_OVERLAPPED = 0x40000000;
    private const int ERROR_IO_PENDING = 997;
    private const int HIDP_STATUS_SUCCESS = 0x00110000;

    [StructLayout(LayoutKind.Sequential)]
    private struct SP_DEVICE_INTERFACE_DATA { public uint cbSize; public Guid InterfaceClassGuid; public uint Flags; public IntPtr Reserved; }

    [StructLayout(LayoutKind.Sequential)]
    private struct HIDD_ATTRIBUTES { public int Size; public ushort VendorID; public ushort ProductID; public ushort VersionNumber; }

    [StructLayout(LayoutKind.Sequential)]
    private struct HIDP_CAPS
    {
        public ushort Usage, UsagePage, InputReportByteLength, OutputReportByteLength, FeatureReportByteLength;
        [MarshalAs(UnmanagedType.ByValArray, SizeConst = 17)] public ushort[] Reserved;
        public ushort NumberLinkCollectionNodes, NumberInputButtonCaps, NumberInputValueCaps, NumberInputDataIndices;
        public ushort NumberOutputButtonCaps, NumberOutputValueCaps, NumberOutputDataIndices;
        public ushort NumberFeatureButtonCaps, NumberFeatureValueCaps, NumberFeatureDataIndices;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct XINPUT_GAMEPAD
    {
        public ushort wButtons;
        public byte bLeftTrigger, bRightTrigger;
        public short sThumbLX, sThumbLY, sThumbRX, sThumbRY;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct XINPUT_STATE { public uint dwPacketNumber; public XINPUT_GAMEPAD Gamepad; }

    [StructLayout(LayoutKind.Sequential)]
    private struct XINPUT_VIBRATION { public ushort wLeftMotorSpeed, wRightMotorSpeed; }

    [DllImport("hid.dll", SetLastError = true)] private static extern void HidD_GetHidGuid(out Guid hidGuid);
    [DllImport("hid.dll", SetLastError = true)] private static extern bool HidD_GetAttributes(SafeFileHandle h, ref HIDD_ATTRIBUTES attrs);
    [DllImport("hid.dll", SetLastError = true)] private static extern bool HidD_GetPreparsedData(SafeFileHandle h, out IntPtr ppd);
    [DllImport("hid.dll", SetLastError = true)] private static extern bool HidD_FreePreparsedData(IntPtr ppd);
    [DllImport("hid.dll", SetLastError = true)] private static extern int HidP_GetCaps(IntPtr ppd, out HIDP_CAPS caps);
    [DllImport("hid.dll", SetLastError = true)] private static extern bool HidD_GetFeature(SafeFileHandle h, byte[] reportBuffer, int reportBufferLength);

    [DllImport("setupapi.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern IntPtr SetupDiGetClassDevs(ref Guid classGuid, IntPtr enumerator, IntPtr hwndParent, uint flags);
    [DllImport("setupapi.dll", SetLastError = true)]
    private static extern bool SetupDiEnumDeviceInterfaces(IntPtr devInfo, IntPtr devInfoData, ref Guid interfaceClassGuid, uint memberIndex, ref SP_DEVICE_INTERFACE_DATA deviceInterfaceData);
    [DllImport("setupapi.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern bool SetupDiGetDeviceInterfaceDetail(IntPtr devInfo, ref SP_DEVICE_INTERFACE_DATA iface, IntPtr detailData, uint detailSize, out uint reqSize, IntPtr devInfoData);
    [DllImport("setupapi.dll", SetLastError = true)]
    private static extern bool SetupDiDestroyDeviceInfoList(IntPtr devInfo);

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern SafeFileHandle CreateFile(string fileName, uint access, uint share, IntPtr sec, uint disp, uint flags, IntPtr template);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool ReadFile(SafeFileHandle h, byte[] buf, uint toRead, out uint read, ref NativeOverlapped ov);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool WriteFile(SafeFileHandle h, byte[] buf, uint toWrite, out uint written, ref NativeOverlapped ov);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool GetOverlappedResult(SafeFileHandle h, ref NativeOverlapped ov, out uint transferred, bool wait);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool CancelIoEx(SafeFileHandle h, ref NativeOverlapped ov);

    [DllImport("xinput1_4.dll", EntryPoint = "XInputGetState")]
    private static extern uint XInputGetState(int dwUserIndex, out XINPUT_STATE pState);
    [DllImport("xinput1_4.dll", EntryPoint = "XInputSetState")]
    private static extern uint XInputSetState(int dwUserIndex, ref XINPUT_VIBRATION pVibration);
}

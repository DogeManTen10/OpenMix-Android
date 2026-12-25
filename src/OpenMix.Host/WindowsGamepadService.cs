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
    private long _seq;

    // Native rumble state
    private byte _rumbleStrong;
    private byte _rumbleWeak;
    private long _rumbleUntilMs;
    private bool _rumbleDirty;
    private bool _isDualSense;
    private bool _isBluetooth;
    private int _xinputUser = -1;
    private SafeFileHandle? _hidHandle;
    private int _hidOutLen;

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
                buttons = (bool[])_buttons.Clone(),
                triggers = (float[])_triggers.Clone(),
                axes = (float[])_axes.Clone(),
                seq = _seq,
            };
        }
    }

    public void Rumble(float strong, float weak, int durationMs)
    {
        lock (_lock)
        {
            if (!_connected) return;
            _rumbleStrong = (byte)Math.Clamp((int)MathF.Round(strong * 255f), 0, 255);
            _rumbleWeak = (byte)Math.Clamp((int)MathF.Round(weak * 255f), 0, 255);
            _rumbleUntilMs = Environment.TickCount64 + Math.Clamp(durationMs, 25, 350);
            _rumbleDirty = true;
        }
    }

    public void Dispose()
    {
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
                        TickRumble();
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
                        TickRumble();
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

        if (!ev.WaitOne(120))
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

        if (_isDualSense)
        {
            if (rid == 0x01 && len >= 64)
            {
                // DualSense USB full report (64 bytes)
                lx = NormAxis(b[1]); ly = NormAxis(b[2]);
                rx = NormAxis(b[3]); ry = NormAxis(b[4]);
                lt = b[5] / 255f; rt = b[6] / 255f;
                btn1 = b[8]; btn2 = b[9];
            }
            else if (rid == 0x31 && len >= 14)
            {
                // DualSense Bluetooth full report (78 bytes; offset +1 from USB)
                lx = NormAxis(b[2]); ly = NormAxis(b[3]);
                rx = NormAxis(b[4]); ry = NormAxis(b[5]);
                lt = b[6] / 255f; rt = b[7] / 255f;
                btn1 = b[9]; btn2 = b[10];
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

    private void TickRumble()
    {
        byte strong, weak;
        bool send = false;
        long now = Environment.TickCount64;
        lock (_lock)
        {
            if (_rumbleUntilMs > 0 && now >= _rumbleUntilMs)
            {
                _rumbleUntilMs = 0;
                _rumbleStrong = 0;
                _rumbleWeak = 0;
                _rumbleDirty = true;
            }
            if (_rumbleDirty)
            {
                _rumbleDirty = false;
                send = true;
            }
            strong = _rumbleStrong;
            weak = _rumbleWeak;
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

        if (_hidHandle is { IsInvalid: false, IsClosed: false } h && _isDualSense)
        {
            try
            {
                if (!_isBluetooth)
                {
                    // DualSense USB Output Report 0x02 (48 bytes)
                    var rep = new byte[Math.Max(48, _hidOutLen)];
                    rep[0] = 0x02;
                    rep[1] = 0x03; // Enable rumble emulation + motor flags
                    rep[2] = 0x00;
                    rep[3] = weak;   // Right (high-freq) motor
                    rep[4] = strong; // Left (low-freq) motor
                    WriteHidReport(h, rep);
                }
                else if (_hidOutLen >= 78)
                {
                    // DualSense Bluetooth Enhanced Output Report 0x31 (78 bytes with CRC32)
                    var rep = new byte[78];
                    rep[0] = 0x31;
                    rep[1] = 0x02; // HID flag
                    rep[2] = 0x03; // Valid flag 0: rumble
                    rep[3] = 0x00;
                    rep[4] = weak;
                    rep[5] = strong;
                    uint crc = ComputeDualSenseBtCrc32(rep, 74);
                    rep[74] = (byte)(crc & 0xFF);
                    rep[75] = (byte)((crc >> 8) & 0xFF);
                    rep[76] = (byte)((crc >> 16) & 0xFF);
                    rep[77] = (byte)((crc >> 24) & 0xFF);
                    WriteHidReport(h, rep);
                }
            }
            catch { }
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

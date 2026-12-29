#pragma warning disable CA1416
#pragma warning disable CA1422
using System;
using Android.OS;
using Android.Views;

namespace OpenMix.Android;

/// <summary>
/// Native Android Bluetooth &amp; USB controller service providing 1:1 parity with WindowsGamepadService:
/// captures PS5 DualSense, Xbox, Switch Pro &amp; standard Android gamepads via DispatchKeyEvent /
/// DispatchGenericMotionEvent (avoiding WebView's inconsistent Gamepad API &amp; Circle/Back exits) and
/// drives native controller rumble via InputDevice.VibratorManager / Vibrator!
/// </summary>
internal sealed class AndroidGamepadService
{
    private readonly object _lock = new();
    private bool _connected;
    private int _deviceId = -1;
    private string _kind = "xbox";
    private string _name = "";
    private bool _isDualSense;
    private long _lastEventMs;
    private readonly bool[] _buttons = new bool[16];
    private readonly float[] _triggers = new float[2];
    private readonly float[] _axes = new float[4];

    public bool IsConnected
    {
        get
        {
            lock (_lock)
            {
                RefreshConnectedLocked();
                return _connected;
            }
        }
    }

    private static bool IsGamepadDevice(InputDevice? dev)
    {
        if (dev == null || dev.IsVirtual) return false;
        var src = dev.Sources;
        return src.HasFlag(InputSourceType.Gamepad) || src.HasFlag(InputSourceType.Joystick);
    }

    private static (string kind, bool dualSense, string label) Classify(InputDevice dev)
    {
        string raw = (dev.Name ?? "Controller").Trim();
        string low = raw.ToLowerInvariant();
        bool ps = low.Contains("dualsense") || low.Contains("dualshock") || low.Contains("wireless controller") || low.Contains("sony") || low.Contains("playstation") || low.Contains("ps5") || low.Contains("ps4");
        bool ds = low.Contains("dualsense") || low.Contains("0ce6") || low.Contains("0df2");
        return (ps ? "ps" : "xbox", ds, string.IsNullOrEmpty(raw) ? (ps ? "PS5 DualSense" : "Xbox Controller") : raw);
    }

    private void TouchDeviceLocked(InputDevice dev)
    {
        _deviceId = dev.Id;
        var (k, ds, lbl) = Classify(dev);
        _kind = k;
        _isDualSense = ds;
        _name = lbl;
        _connected = true;
        _lastEventMs = System.Environment.TickCount64;
    }

    private void RefreshConnectedLocked()
    {
        if (_deviceId >= 0)
        {
            var cur = InputDevice.GetDevice(_deviceId);
            if (cur != null && IsGamepadDevice(cur))
            {
                _connected = true;
                return;
            }
            _deviceId = -1;
            _connected = false;
            Array.Clear(_buttons);
            Array.Clear(_triggers);
            Array.Clear(_axes);
        }
        try
        {
            var ids = InputDevice.GetDeviceIds();
            if (ids != null)
            {
                foreach (var id in ids)
                {
                    var dev = InputDevice.GetDevice(id);
                    if (IsGamepadDevice(dev))
                    {
                        TouchDeviceLocked(dev!);
                        return;
                    }
                }
            }
        }
        catch { }
    }

    public bool HandleKeyEvent(KeyEvent? e)
    {
        if (e == null) return false;
        var dev = e.Device;
        if (!IsGamepadDevice(dev)) return false;

        int idx = MapKey(e.KeyCode);
        if (idx < 0)
        {
            // Swallow controller Back so Circle/B never exits the Activity accidentally
            if (e.KeyCode == Keycode.Back) idx = 1;
            else return false;
        }

        bool down = e.Action == KeyEventActions.Down;
        lock (_lock)
        {
            TouchDeviceLocked(dev!);
            _buttons[idx] = down;
            if (idx == 6) _triggers[0] = down ? 1f : 0f;
            if (idx == 7) _triggers[1] = down ? 1f : 0f;
        }
        return true;
    }

    public bool HandleMotionEvent(MotionEvent? e)
    {
        if (e == null) return false;
        var dev = e.Device;
        if (!IsGamepadDevice(dev)) return false;
        if (e.Action != MotionEventActions.Move) return false;

        static float Dz(float v) => MathF.Abs(v) < 0.08f ? 0f : Math.Clamp(v, -1f, 1f);
        float lx = Dz(e.GetAxisValue(Axis.X));
        float ly = Dz(e.GetAxisValue(Axis.Y));
        float rx = Dz(e.GetAxisValue(Axis.Z));
        float ry = Dz(e.GetAxisValue(Axis.Rz));
        // Some Xbox/Android pads map right stick to Rx/Ry instead of Z/Rz
        if (rx == 0f && ry == 0f)
        {
            float arx = Dz(e.GetAxisValue(Axis.Rx));
            float ary = Dz(e.GetAxisValue(Axis.Ry));
            if (arx != 0f || ary != 0f) { rx = arx; ry = ary; }
        }

        float lt = Math.Clamp(MathF.Max(e.GetAxisValue(Axis.Ltrigger), e.GetAxisValue(Axis.Brake)), 0f, 1f);
        float rt = Math.Clamp(MathF.Max(e.GetAxisValue(Axis.Rtrigger), e.GetAxisValue(Axis.Gas)), 0f, 1f);
        float hx = e.GetAxisValue(Axis.HatX);
        float hy = e.GetAxisValue(Axis.HatY);

        lock (_lock)
        {
            TouchDeviceLocked(dev!);
            _axes[0] = lx;
            _axes[1] = ly;
            _axes[2] = rx;
            _axes[3] = ry;
            _triggers[0] = lt;
            _triggers[1] = rt;
            _buttons[6] = lt > 0.25f;
            _buttons[7] = rt > 0.25f;
            _buttons[12] = hy < -0.5f;
            _buttons[13] = hy > 0.5f;
            _buttons[14] = hx < -0.5f;
            _buttons[15] = hx > 0.5f;
        }
        return true;
    }

    private static int MapKey(Keycode code) => code switch
    {
        Keycode.ButtonA => 0,       // Cross / A
        Keycode.ButtonB => 1,       // Circle / B
        Keycode.ButtonX => 2,       // Square / X
        Keycode.ButtonY => 3,       // Triangle / Y
        Keycode.ButtonL1 => 4,      // L1 / LB
        Keycode.ButtonR1 => 5,      // R1 / RB
        Keycode.ButtonL2 => 6,      // L2 / LT
        Keycode.ButtonR2 => 7,      // R2 / RT
        Keycode.ButtonSelect => 8,  // Create / View
        Keycode.ButtonStart => 9,   // Options / Menu
        Keycode.ButtonThumbl => 10, // L3
        Keycode.ButtonThumbr => 11, // R3
        Keycode.DpadUp => 12,
        Keycode.DpadDown => 13,
        Keycode.DpadLeft => 14,
        Keycode.DpadRight => 15,
        _ => -1,
    };

    public object GetState()
    {
        lock (_lock)
        {
            RefreshConnectedLocked();
            return new
            {
                connected = _connected,
                kind = _kind,
                name = _name,
                isDualSense = _isDualSense,
                buttons = (bool[])_buttons.Clone(),
                triggers = (float[])_triggers.Clone(),
                axes = (float[])_axes.Clone(),
                touch = new { active = false, x = 0f, y = 0f, vx = 0f, pressed = false, fingers = 0 },
            };
        }
    }

    public bool Rumble(double strong, double weak, int durationMs)
    {
        int devId;
        lock (_lock)
        {
            RefreshConnectedLocked();
            if (!_connected || _deviceId < 0) return false;
            devId = _deviceId;
        }
        try
        {
            var dev = InputDevice.GetDevice(devId);
            if (dev == null) return false;
            int dur = Math.Clamp(durationMs, 20, 320);
            int amp = Math.Clamp((int)Math.Round(Math.Max(strong, weak) * 255.0), 1, 255);
            if (Build.VERSION.SdkInt >= BuildVersionCodes.S)
            {
                var vm = dev.VibratorManager;
                var vib = vm?.DefaultVibrator;
                if (vib != null && vib.HasVibrator)
                {
                    vib.Vibrate(VibrationEffect.CreateOneShot(dur, amp));
                    return true;
                }
            }
            var legacy = dev.Vibrator;
            if (legacy != null && legacy.HasVibrator)
            {
                if (Build.VERSION.SdkInt >= BuildVersionCodes.O)
                    legacy.Vibrate(VibrationEffect.CreateOneShot(dur, amp));
                else
                    legacy.Vibrate(dur);
                return true;
            }
        }
        catch { }
        return false;
    }
}

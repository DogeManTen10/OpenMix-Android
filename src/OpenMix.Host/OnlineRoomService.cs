using System.Diagnostics;
using System.Text.RegularExpressions;

namespace OpenMix.Host;

/// <summary>
/// Zero-config Online Friends Room tunnel for OpenMix PC.
/// Prefers cloudflared if installed; otherwise uses built-in Windows OpenSSH (ssh.exe -> localhost.run)
/// so friends anywhere on the internet can open a public https:// link, hear live audio, and drop cards!
/// </summary>
internal sealed class OnlineRoomService : IDisposable
{
    private readonly object _gate = new();
    private Process? _proc;
    private string _publicUrl = "";
    private string _provider = "";
    private string _error = "";
    private bool _starting;

    // Match ONLY real public tunnel endpoints — never banner links like https://admin.localhost.run!
    private static readonly Regex UrlRx = new(@"https://(?!admin\.|docs\.|www\.)[a-z0-9][a-z0-9\-\.]+\.(?:trycloudflare\.com|lhr\.life|serveo\.net|serveousercontent\.com)\b",
        RegexOptions.IgnoreCase | RegexOptions.Compiled);

    public object Status()
    {
        lock (_gate)
        {
            bool alive = _proc != null && !_proc.HasExited;
            if (!alive && !string.IsNullOrEmpty(_publicUrl)) { _publicUrl = ""; _starting = false; }
            return new
            {
                active = alive && !string.IsNullOrEmpty(_publicUrl),
                starting = _starting && alive,
                url = alive ? _publicUrl : "",
                provider = alive ? _provider : "",
                error = _error
            };
        }
    }

    public async Task<object> StartAsync(int localPort)
    {
        Stop();
        lock (_gate)
        {
            _starting = true;
            _error = "";
            _publicUrl = "";
        }

        // 1) Prefer cloudflared if available
        string? cf = FindExe("cloudflared.exe");
        if (cf != null)
        {
            var ok = await TryLaunchAsync(cf, $"tunnel --no-autoupdate --url http://127.0.0.1:{localPort}", "Cloudflare Tunnel", 10000);
            if (ok) return Status();
            Stop();
        }

        // 2) Built-in Windows OpenSSH -> localhost.run (zero signup, instant HTTPS)
        string? ssh = FindExe("ssh.exe");
        if (ssh == null)
        {
            var sysSsh = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.System), "OpenSSH", "ssh.exe");
            if (File.Exists(sysSsh)) ssh = sysSsh;
        }
        if (ssh != null)
        {
            var ok = await TryLaunchAsync(ssh,
                $"-T -o StrictHostKeyChecking=no -o UserKnownHostsFile=NUL -o ServerAliveInterval=25 -o ConnectTimeout=10 -o ExitOnForwardFailure=yes -R 80:127.0.0.1:{localPort} nokey@localhost.run",
                "localhost.run", 12000);
            if (ok) return Status();
            Stop();

            // Fallback: serveo.net
            ok = await TryLaunchAsync(ssh,
                $"-T -o StrictHostKeyChecking=no -o UserKnownHostsFile=NUL -o ServerAliveInterval=25 -o ConnectTimeout=10 -o ExitOnForwardFailure=yes -R 80:127.0.0.1:{localPort} serveo.net",
                "serveo.net", 10000);
            if (ok) return Status();
            Stop();
        }

        lock (_gate)
        {
            _starting = false;
            if (string.IsNullOrEmpty(_error))
                _error = "Could not open public tunnel (check internet connection or Windows OpenSSH).";
        }
        return Status();
    }

    private async Task<bool> TryLaunchAsync(string exe, string args, string providerName, int timeoutMs)
    {
        var tcs = new TaskCompletionSource<string>(TaskCreationOptions.RunContinuationsAsynchronously);
        Process? p = null;
        try
        {
            var psi = new ProcessStartInfo(exe, args)
            {
                UseShellExecute = false,
                RedirectStandardOutput = true,
                RedirectStandardError = true,
                RedirectStandardInput = true,
                CreateNoWindow = true,
            };
            p = Process.Start(psi);
            if (p == null) return false;
            try { p.StandardInput.Close(); } catch { }

            lock (_gate) { _proc = p; _provider = providerName; _starting = true; }

            void Inspect(string? line)
            {
                if (string.IsNullOrEmpty(line)) return;
                // Strip ANSI escape codes if any
                var clean = Regex.Replace(line, @"\x1B\[[0-9;]*[A-Za-z]", "");
                var m = UrlRx.Match(clean);
                if (m.Success)
                {
                    string url = m.Value.TrimEnd('/') + "/";
                    lock (_gate) { _publicUrl = url; _starting = false; _error = ""; }
                    tcs.TrySetResult(url);
                }
            }

            p.OutputDataReceived += (_, e) => Inspect(e.Data);
            p.ErrorDataReceived += (_, e) => Inspect(e.Data);
            p.Exited += (_, _) =>
            {
                lock (_gate) { _starting = false; }
                tcs.TrySetResult("");
            };
            p.EnableRaisingEvents = true;
            p.BeginOutputReadLine();
            p.BeginErrorReadLine();

            var done = await Task.WhenAny(tcs.Task, Task.Delay(timeoutMs));
            if (done == tcs.Task && !string.IsNullOrEmpty(tcs.Task.Result) && !p.HasExited)
            {
                Console.WriteLine($"online-room: {providerName} ready -> {tcs.Task.Result}");
                return true;
            }
            return false;
        }
        catch (Exception ex)
        {
            lock (_gate) { _error = ex.Message; _starting = false; }
            try { p?.Kill(entireProcessTree: true); } catch { }
            return false;
        }
    }

    public void Stop()
    {
        Process? p;
        lock (_gate)
        {
            p = _proc;
            _proc = null;
            _publicUrl = "";
            _provider = "";
            _starting = false;
        }
        if (p != null)
        {
            try { if (!p.HasExited) p.Kill(entireProcessTree: true); } catch { }
            try { p.Dispose(); } catch { }
        }
    }

    private static string? FindExe(string name)
    {
        var pathEnv = Environment.GetEnvironmentVariable("PATH") ?? "";
        foreach (var dir in pathEnv.Split(Path.PathSeparator, StringSplitOptions.RemoveEmptyEntries))
        {
            try
            {
                var full = Path.Combine(dir.Trim(), name);
                if (File.Exists(full)) return full;
            }
            catch { }
        }
        return null;
    }

    public void Dispose() => Stop();
}

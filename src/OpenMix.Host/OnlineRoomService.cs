using System.Diagnostics;
using System.Text.RegularExpressions;

namespace OpenMix.Host;

/// <summary>
/// Rock-solid zero-config Online Friends Room tunnel for OpenMix PC.
/// Uses official Cloudflare Quick Tunnel (cloudflared.exe, auto-downloaded on demand into tools/cloudflared.exe),
/// falls back to built-in Windows OpenSSH (localhost.run without closing stdin!), and creates a short easy-to-type
/// redirect URL (e.g. https://tinyurl.com/...) alongside the direct HTTPS tunnel link!
/// </summary>
internal sealed class OnlineRoomService : IDisposable
{
    private readonly object _gate = new();
    private Process? _proc;
    private string _publicUrl = "";
    private string _shortUrl = "";
    private string _provider = "";
    private string _error = "";
    private bool _starting;

    private static readonly HttpClient Http = new() { Timeout = TimeSpan.FromSeconds(15) };

    // Match ONLY real public tunnel endpoints — never banner/docs/admin links!
    private static readonly Regex UrlRx = new(@"https://(?!admin\.|docs\.|www\.|developers\.)[a-z0-9][a-z0-9\-\.]+\.(?:trycloudflare\.com|lhr\.life|serveo\.net|serveousercontent\.com)\b",
        RegexOptions.IgnoreCase | RegexOptions.Compiled);

    public object Status()
    {
        lock (_gate)
        {
            bool alive = _proc != null && !_proc.HasExited;
            if (!alive && !string.IsNullOrEmpty(_publicUrl)) { _publicUrl = ""; _shortUrl = ""; _starting = false; }
            return new
            {
                active = alive && !string.IsNullOrEmpty(_publicUrl),
                starting = _starting && alive,
                url = alive ? (_shortUrl.Length > 0 ? _shortUrl : _publicUrl) : "",
                directUrl = alive ? _publicUrl : "",
                shortUrl = alive ? _shortUrl : "",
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
            _shortUrl = "";
        }

        // 1) Prefer Cloudflare Quick Tunnel (--protocol http2 avoids UDP/QUIC blocks and connects in ~3s!)
        string? cf = await EnsureCloudflaredAsync();
        if (cf != null)
        {
            var ok = await TryLaunchAsync(cf, $"tunnel --no-autoupdate --protocol http2 --url http://127.0.0.1:{localPort}", "Cloudflare Tunnel", 15000);
            if (ok)
            {
                await Task.Delay(1800); // let Cloudflare edge DNS propagate before displaying the link
                await TryShortenAsync();
                return Status();
            }
            Stop();
        }

        // 2) Fallback: Built-in Windows OpenSSH -> localhost.run (keep stdin open so tunnel stays alive!)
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
            if (ok)
            {
                await TryShortenAsync();
                return Status();
            }
            Stop();
        }

        lock (_gate)
        {
            _starting = false;
            if (string.IsNullOrEmpty(_error))
                _error = "Could not open Online Room tunnel (check internet connection).";
        }
        return Status();
    }

    private async Task TryShortenAsync()
    {
        string raw;
        lock (_gate) raw = _publicUrl;
        if (string.IsNullOrEmpty(raw)) return;
        try
        {
            // Try custom short openmix-XXXX alias via is.gd (instant 301 redirect, super easy to type!)
            string code = "openmix" + Random.Shared.Next(100, 9999);
            string api = $"https://is.gd/create.php?format=simple&url={Uri.EscapeDataString(raw)}&shorturl={code}";
            using var resp = await Http.GetAsync(api);
            if (resp.IsSuccessStatusCode)
            {
                var body = (await resp.Content.ReadAsStringAsync()).Trim();
                if (body.StartsWith("https://is.gd/", StringComparison.OrdinalIgnoreCase))
                {
                    lock (_gate) _shortUrl = body;
                    Console.WriteLine($"online-room: short link -> {body}");
                    return;
                }
            }
            // Fallback: plain tinyurl
            using var r2 = await Http.GetAsync($"https://tinyurl.com/api-create.php?url={Uri.EscapeDataString(raw)}");
            if (r2.IsSuccessStatusCode)
            {
                var b2 = (await r2.Content.ReadAsStringAsync()).Trim();
                if (b2.StartsWith("https://tinyurl.com/", StringComparison.OrdinalIgnoreCase))
                {
                    lock (_gate) _shortUrl = b2;
                    Console.WriteLine($"online-room: short link -> {b2}");
                }
            }
        }
        catch { }
    }

    private static async Task<string?> EnsureCloudflaredAsync()
    {
        var pathHit = FindExe("cloudflared.exe");
        if (pathHit != null) return pathHit;

        var candidates = new[]
        {
            Path.Combine(AppContext.BaseDirectory, "tools", "cloudflared.exe"),
            @"D:\OpenMix\tools\cloudflared.exe",
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "OpenMix", "tools", "cloudflared.exe"),
        };
        foreach (var c in candidates)
            if (File.Exists(c) && new FileInfo(c).Length > 1_000_000) return c;

        try
        {
            string dest = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "OpenMix", "tools", "cloudflared.exe");
            Directory.CreateDirectory(Path.GetDirectoryName(dest)!);
            string tmp = dest + ".dl";
            Console.WriteLine("online-room: downloading cloudflared.exe...");
            using var dlHttp = new HttpClient { Timeout = TimeSpan.FromSeconds(45) };
            using var resp = await dlHttp.GetAsync("https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe", HttpCompletionOption.ResponseHeadersRead);
            resp.EnsureSuccessStatusCode();
            await using (var fs = new FileStream(tmp, FileMode.Create, FileAccess.Write, FileShare.None))
                await resp.Content.CopyToAsync(fs);
            File.Move(tmp, dest, true);
            Console.WriteLine("online-room: cloudflared.exe ready!");
            return dest;
        }
        catch (Exception ex)
        {
            Console.WriteLine($"online-room: cloudflared download failed ({ex.Message})");
            return null;
        }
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
            // IMPORTANT: Do NOT close StandardInput! Closing stdin causes ssh tunnels to terminate immediately.

            lock (_gate) { _proc = p; _provider = providerName; _starting = true; }

            void Inspect(string? line)
            {
                if (string.IsNullOrEmpty(line)) return;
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
            _shortUrl = "";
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

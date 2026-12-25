using System.Collections.Concurrent;
using System.Text.Json;
using System.Text.RegularExpressions;
using OpenMix.Cards;

namespace OpenMix.Host;

/// <summary>
/// Resolves crisp Discord Rich Presence album & card covers:
///  • Licensed & custom real-world songs -> Apple Music (iTunes Search API, 1000×1000 HD with smart artist/title scoring)
///  • In-house Harmonix / DropMix originals & FX cards (or any track missing on Apple Music) -> http://dropmixin.com/w/api.php
///  • Falls back cleanly to the OpenMix icon if neither source has a match.
/// Shared by both OpenMix PC (OpenMix.Host) and OpenMix Mobile (OpenMix.Android).
/// </summary>
internal static class DiscordArtResolver
{
    public const string DefaultFallbackUrl = "https://raw.githubusercontent.com/DogeManTen10/OpenMix-Android/main/src/OpenMix.Host/wwwroot/icons/default.png";

    private static readonly ConcurrentDictionary<string, string> Cache = new(StringComparer.OrdinalIgnoreCase);
    private static readonly Regex CardCodeRx = new(@"^([sp]\d+)_?(c\d+)", RegexOptions.IgnoreCase | RegexOptions.Compiled);
    private static readonly Regex FeatRx = new(@"\s*[\(\[](?:ft\.?|feat\.?|featuring)\b[^\)\]]*[\)\]]", RegexOptions.IgnoreCase | RegexOptions.Compiled);
    private static readonly Regex WikiFileRx = new(@"^File:[SP]\d+C\d+\.(?:png|jpe?g|webp)$", RegexOptions.IgnoreCase | RegexOptions.Compiled);

    public static async Task<string> ResolveAsync(Card? card, HttpClient http, string fallbackUrl = DefaultFallbackUrl, CancellationToken ct = default)
    {
        if (card == null || string.IsNullOrWhiteSpace(card.Name))
            return fallbackUrl;

        string key = $"{card.Cid}|{card.Artist}|{card.Name}";
        if (Cache.TryGetValue(key, out var cached))
            return cached;

        bool isInHouse = card.Type == CardType.Fx
            || (!string.IsNullOrEmpty(card.SourceCid) && (card.SourceCid.StartsWith("HMX_", StringComparison.OrdinalIgnoreCase)
                || card.SourceCid.StartsWith("FX_", StringComparison.OrdinalIgnoreCase)))
            || (!string.IsNullOrEmpty(card.Artist) && card.Artist.Contains("Harmonix", StringComparison.OrdinalIgnoreCase));

        string? resolved = null;
        if (isInHouse)
        {
            // Harmonix in-house originals & FX cards -> dropmixin.com Wiki first, Apple Music fallback
            resolved = await LookupDropMixWikiAsync(card, http, ct)
                    ?? await LookupAppleMusicAsync(card, http, ct);
        }
        else
        {
            // Licensed songs & custom remapped cards -> Apple Music 1000×1000 HD first, dropmixin.com Wiki fallback
            resolved = await LookupAppleMusicAsync(card, http, ct)
                    ?? await LookupDropMixWikiAsync(card, http, ct);
        }

        string finalUrl = string.IsNullOrWhiteSpace(resolved) ? fallbackUrl : resolved;
        Cache[key] = finalUrl;
        return finalUrl;
    }

    private static async Task<string?> LookupAppleMusicAsync(Card card, HttpClient http, CancellationToken ct)
    {
        try
        {
            string cleanTitle = FeatRx.Replace(card.Name ?? "", "").Trim();
            string cleanArtist = FeatRx.Replace(card.Artist ?? "", "").Trim();
            if (string.IsNullOrWhiteSpace(cleanTitle)) return null;

            string query = string.IsNullOrWhiteSpace(cleanArtist) ? cleanTitle : $"{cleanArtist} {cleanTitle}";
            string url = $"https://itunes.apple.com/search?term={Uri.EscapeDataString(query)}&entity=song&limit=6";
            var json = await http.GetStringAsync(url, ct);
            using var doc = JsonDocument.Parse(json);
            if (!doc.RootElement.TryGetProperty("results", out var arr) || arr.GetArrayLength() == 0)
                return null;

            string normTitle = Normalize(cleanTitle);
            string normArtist = Normalize(cleanArtist);

            string? bestArt = null;
            int bestScore = int.MinValue;
            foreach (var item in arr.EnumerateArray())
            {
                if (!item.TryGetProperty("artworkUrl100", out var au) || au.GetString() is not { Length: > 0 } rawUrl)
                    continue;
                string trk = item.TryGetProperty("trackName", out var tn) ? Normalize(tn.GetString() ?? "") : "";
                string art = item.TryGetProperty("artistName", out var an) ? Normalize(an.GetString() ?? "") : "";

                int score = 0;
                if (trk == normTitle) score += 60;
                else if (trk.Contains(normTitle) || normTitle.Contains(trk)) score += 35;

                if (normArtist.Length > 0)
                {
                    if (art == normArtist) score += 60;
                    else if (art.Contains(normArtist) || normArtist.Contains(art)) score += 35;
                    else score -= 25;
                }
                if (trk.Contains("karaoke") || art.Contains("karaoke") || art.Contains("tribute") || trk.Contains("lullaby"))
                    score -= 80;

                if (score > bestScore)
                {
                    bestScore = score;
                    bestArt = rawUrl;
                }
            }

            // Require at least a reasonable match so bogus karaoke/unrelated hits fall through cleanly to dropmixin.com!
            if (bestArt == null || bestScore < 20) return null;
            return bestArt.Replace("100x100bb", "1000x1000bb", StringComparison.OrdinalIgnoreCase);
        }
        catch { return null; }
    }

    private static async Task<string?> LookupDropMixWikiAsync(Card card, HttpClient http, CancellationToken ct)
    {
        try
        {
            // 1) Fast exact lookup using the card's CID code (e.g. s01_c005_... -> File:S01C005.png, s02_c020_... -> File:S02C020.png)
            var m = CardCodeRx.Match(card.Cid ?? "");
            if (m.Success)
            {
                string fileTitle = $"File:{m.Groups[1].Value.ToUpperInvariant()}{m.Groups[2].Value.ToUpperInvariant()}.png";
                var direct = await ResolveWikiImageUrlAsync(fileTitle, http, ct);
                if (direct != null) return direct;
            }

            // 2) Fallback: search dropmixin.com wiki for "Card: <Song Name>" and pick its File:SxxCxxx.png card art
            string cleanName = FeatRx.Replace(card.Name ?? "", "").Trim();
            if (string.IsNullOrWhiteSpace(cleanName)) return null;
            string searchUrl = $"http://dropmixin.com/w/api.php?action=query&list=search&srsearch={Uri.EscapeDataString("Card: " + cleanName)}&format=json&srlimit=4";
            var sJson = await http.GetStringAsync(searchUrl, ct);
            using var sDoc = JsonDocument.Parse(sJson);
            if (!sDoc.RootElement.TryGetProperty("query", out var qEl) ||
                !qEl.TryGetProperty("search", out var hits) ||
                hits.GetArrayLength() == 0)
                return null;

            string? chosenPage = null;
            string typeHint = card.Type.ToString();
            foreach (var h in hits.EnumerateArray())
            {
                var t = h.TryGetProperty("title", out var te) ? (te.GetString() ?? "") : "";
                if (string.IsNullOrEmpty(t)) continue;
                chosenPage ??= t;
                if (t.Contains(typeHint, StringComparison.OrdinalIgnoreCase)) { chosenPage = t; break; }
            }
            if (string.IsNullOrEmpty(chosenPage)) return null;

            string imgListUrl = $"http://dropmixin.com/w/api.php?action=query&titles={Uri.EscapeDataString(chosenPage)}&prop=images&format=json";
            var iJson = await http.GetStringAsync(imgListUrl, ct);
            using var iDoc = JsonDocument.Parse(iJson);
            if (!iDoc.RootElement.TryGetProperty("query", out var iq) || !iq.TryGetProperty("pages", out var pages))
                return null;

            foreach (var p in pages.EnumerateObject())
            {
                if (!p.Value.TryGetProperty("images", out var imgs)) continue;
                foreach (var img in imgs.EnumerateArray())
                {
                    var ft = img.TryGetProperty("title", out var fte) ? (fte.GetString() ?? "") : "";
                    if (WikiFileRx.IsMatch(ft))
                        return await ResolveWikiImageUrlAsync(ft, http, ct);
                }
            }
        }
        catch { }
        return null;
    }

    private static async Task<string?> ResolveWikiImageUrlAsync(string fileTitle, HttpClient http, CancellationToken ct)
    {
        string url = $"http://dropmixin.com/w/api.php?action=query&titles={Uri.EscapeDataString(fileTitle)}&prop=imageinfo&iiprop=url&format=json";
        var json = await http.GetStringAsync(url, ct);
        using var doc = JsonDocument.Parse(json);
        if (!doc.RootElement.TryGetProperty("query", out var q) || !q.TryGetProperty("pages", out var pages))
            return null;
        foreach (var p in pages.EnumerateObject())
        {
            if (p.Value.TryGetProperty("imageinfo", out var info) && info.GetArrayLength() > 0 &&
                info[0].TryGetProperty("url", out var u) && u.GetString() is { Length: > 0 } imgUrl)
                return imgUrl;
        }
        return null;
    }

    private static string Normalize(string s) =>
        new string((s ?? "").ToLowerInvariant().Where(char.IsLetterOrDigit).ToArray());
}

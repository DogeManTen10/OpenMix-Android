using System;
using System.IO;
using Android.Content;
using Android.Database;
using Android.OS;
using Android.Util;
using IOPath = System.IO.Path;

namespace OpenMix.Android;

/// <summary>
/// Lightweight ContentProvider exposing PNG posters, wallpapers, and clips from CacheDir/shared
/// to Android's native Share Sheet (Discord, Quick Share, Messages, Instagram) without extra deps.
/// </summary>
[ContentProvider(
    new[] { Authority },
    Name = "com.DogeManTen.OpenMixAndroid.OpenMixMediaProvider",
    Exported = false,
    GrantUriPermissions = true)]
public sealed class OpenMixMediaProvider : ContentProvider
{
    public const string Authority = "com.DogeManTen.OpenMixAndroid.media";

    public static global::Android.Net.Uri WriteAndGetUri(Context ctx, string fileName, byte[] data)
    {
        string safe = IOPath.GetFileName(string.IsNullOrWhiteSpace(fileName) ? $"openmix_{DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()}.png" : fileName);
        string dir = IOPath.Combine(ctx.CacheDir!.AbsolutePath, "shared");
        Directory.CreateDirectory(dir);
        string full = IOPath.Combine(dir, safe);
        File.WriteAllBytes(full, data);
        string enc = Uri.EscapeDataString(safe);
        return global::Android.Net.Uri.Parse($"content://{Authority}/{enc}")!;
    }

    public override bool OnCreate() => true;

    public override string GetType(global::Android.Net.Uri uri)
    {
        string name = (uri.LastPathSegment ?? "").ToLowerInvariant();
        if (name.EndsWith(".jpg") || name.EndsWith(".jpeg")) return "image/jpeg";
        if (name.EndsWith(".webp")) return "image/webp";
        if (name.EndsWith(".mp4")) return "video/mp4";
        if (name.EndsWith(".webm")) return "video/webm";
        if (name.EndsWith(".wav")) return "audio/wav";
        return "image/png";
    }

    public override ParcelFileDescriptor? OpenFile(global::Android.Net.Uri uri, string mode)
    {
        try
        {
            var ctx = Context;
            if (ctx == null) return null;
            string safe = IOPath.GetFileName(uri.LastPathSegment ?? "");
            if (string.IsNullOrWhiteSpace(safe)) return null;
            string full = IOPath.Combine(ctx.CacheDir!.AbsolutePath, "shared", safe);
            var jf = new Java.IO.File(full);
            if (!jf.Exists()) return null;
            return ParcelFileDescriptor.Open(jf, ParcelFileMode.ReadOnly);
        }
        catch (Exception ex)
        {
            Log.Warn("OpenMixMediaProvider", $"OpenFile error: {ex.Message}");
            return null;
        }
    }

    public override ICursor? Query(global::Android.Net.Uri uri, string[]? projection, string? selection, string[]? selectionArgs, string? sortOrder)
    {
        try
        {
            var ctx = Context;
            if (ctx == null) return null;
            string safe = IOPath.GetFileName(uri.LastPathSegment ?? "");
            string full = IOPath.Combine(ctx.CacheDir!.AbsolutePath, "shared", safe);
            long size = File.Exists(full) ? new FileInfo(full).Length : 0;
            var cols = projection ?? new[] { global::Android.Provider.OpenableColumns.DisplayName, global::Android.Provider.OpenableColumns.Size };
            var cur = new MatrixCursor(cols);
            var row = new Java.Lang.Object[cols.Length];
            for (int i = 0; i < cols.Length; i++)
            {
                if (cols[i] == global::Android.Provider.OpenableColumns.DisplayName) row[i] = new Java.Lang.String(safe);
                else if (cols[i] == global::Android.Provider.OpenableColumns.Size) row[i] = new Java.Lang.Long(size);
                else row[i] = new Java.Lang.String("");
            }
            cur.AddRow(row);
            return cur;
        }
        catch
        {
            return null;
        }
    }

    public override global::Android.Net.Uri? Insert(global::Android.Net.Uri uri, ContentValues? values) => null;
    public override int Delete(global::Android.Net.Uri uri, string? selection, string[]? selectionArgs) => 0;
    public override int Update(global::Android.Net.Uri uri, ContentValues? values, string? selection, string[]? selectionArgs) => 0;
}

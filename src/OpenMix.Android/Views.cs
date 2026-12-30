using System;
using System.Collections.Generic;
using System.Linq;
using OpenMix.Cards;
using OpenMix.Game;
namespace OpenMix.Android;
static class Views
{
    public record CardV(string Cid, string Name, string Artist, string Type, string Image, string Key, string Mode, float Bpm, int Power, string? Fx,
        string[] Instruments, string Icon, string? Num, string? Print, string? Ability, string? Picto, string[]? Genres = null, string? Year = null, string? Illustrator = null, string? Credits = null, int NumBars = 8, string? PackName = null);
    /// <summary>Printed details (print ID, "NN/15") from the set CSVs, for the physical-card look on phones.</summary>
    public static Dictionary<string, (string print, int index, int count)> Print = new();
    public record PadV(int Pad, CardV? Top, string? Source, string? PlayedBy, int Stack, string? Owner, bool Silenced, bool Valid);
    public record PlayerV(string Name, string Status, int HandCount, string Team);
    public record StateV(long Version, string? You, PadV[] Pads, CardV[] Hand, PlayerV[] Players, int Deck, object Mode, object? Mix, object? Board, object? Badges, object? Walk, object? Gate);
    /// <summary>Mix tempo/key/bar for the screens (set by the host when audio is on).</summary>
    public static Func<object?> MixState = () => null;
    public static Func<object?> BoardState = () => null;
    public static Func<object?> BadgeState = () => null;
    public static Func<object?> WalkState = () => null;
    public static Func<object?> GateState = () => null;
    public static Func<string> ModeId = () => "";
    public static Func<Card, string?> PackNameFor = _ => null;

    public static CardV Of(Card c) => new(c.Cid, c.Name, c.Artist, c.Type.ToString(), c.ImageName,
        c.Key.ToString(), c.Mode.ToString(), c.Tempo, c.Power,
        c.Type != CardType.Fx ? null
        : ModeId() == "lanes" ? "Clears every single request, plus Levels in its row"   // Lanes ignores the card's own ability
        : ModeId() == "party" ? "Meets any request on screen (for no points)"           // Party: FX dismisses every active request
        : (c.ScreenText.Length > 0 ? Loc.Get(c.ScreenText) : null) ?? FxAbility.Parse(c.Ability)?.Describe(),
        c.Instruments, c.Icon,
        Print.TryGetValue(c.Cid, out var pi) && pi.count > 0 ? $"{pi.index:00}/{pi.count}" : null,
        Print.TryGetValue(c.Cid, out var pj) && pj.print.Length > 0 ? pj.print : null,
        c.Type == CardType.Fx && c.Ability.Length > 0 ? c.Ability : null,
        c.Type == CardType.Fx && c.ScreenText.StartsWith("fx_") ? "fxp_" + c.ScreenText[3..] : null,   // official pictogram (assets_raw/obb_ui)
        c.Genres.Length > 0 ? c.Genres.Select(g => g.StartsWith("genre_") ? g[6..] : g).ToArray() : null,
        c.Year.Length > 0 ? c.Year : null, c.Illustrator.Length > 0 ? c.Illustrator : null, c.Credits.Length > 0 ? c.Credits : null,
        c.NumBars > 0 ? c.NumBars : 8, PackNameFor(c));

    public static StateV Of(Table.Snapshot s) => new(
        s.Version, s.You,
        s.Pads.Select(p => new PadV(p.Pad, p.Top is null ? null : Of(p.Top.Card), p.Top?.Source.ToString(), p.Top?.PlayedBy, p.StackCount,
            p.Top?.Owner is Side o && o != Side.None ? o.ToString() : null, p.Top?.Silenced ?? false, p.Top?.Valid ?? true)).ToArray(),
        (s.Hand ?? Array.Empty<Card>()).Select(Of).ToArray(),
        s.Players.Select(p => new PlayerV(p.Name, p.Status.ToString(), p.HandCount, p.Team.ToString())).ToArray(),
        s.DeckCount, s.Mode, MixState(), BoardState(), BadgeState(), WalkState(), GateState());
}

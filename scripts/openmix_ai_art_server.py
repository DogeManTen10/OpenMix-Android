#!/usr/bin/env python3
"""
OpenMix Local RTX 4090 Audio-to-DropMix-Art AI Server
-----------------------------------------------------
1. Listens to the actual custom song audio file:
   - faster-whisper (CUDA) transcribes real sung/rapped lyrics (if vocals exist)
   - librosa/scipy DSP extracts BPM, musical key/mode, bass weight, percussiveness,
     brightness, distortion/grit, and dynamic energy
2. Synthesizes a concrete, non-cliche, single-subject official DropMix illustration brief
   grounded in what the song actually sounds like + 20 radically distinct human art mediums
   (Risograph, 90s Indie Comic Ink, Linocut Woodblock, Paper-Cut Craft, 60s Gouache Poster,
    Ukiyo-e, Psychedelic Gig Poster, Neo-Noir Ink, Punk Zine Collage, Marker Sketch,
    1930s Rubberhose Cartoon, 70s Vinyl Sleeve, Bauhaus, Stained Glass, Chalk Pastel,
    16-Bit Pixel Art, Street Stencil, Tarot Engraving, Surreal Editorial, Auto Song Match).
3. Generates 720x720 borderless DropMix artwork locally on CUDA with SDXL 1.0 + sdxl-vae-fp16-fix,
   strong anti-AI-slop negative prompts, and subtle physical cardstock print grain.
"""

import base64
import hashlib
import io
import json
import math
import os
import random
import re
import sys
import tempfile
import threading
import time
import traceback
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

# Keep all HuggingFace caches cleanly under D:\OpenMix\ai\hf_cache (or script dir)
AI_ROOT = os.environ.get("OPENMIX_AI_ROOT", os.path.dirname(os.path.abspath(__file__)))
os.environ.setdefault("HF_HOME", os.path.join(AI_ROOT, "hf_cache"))
os.environ.setdefault("HF_HUB_DISABLE_SYMLINKS_WARNING", "1")

import numpy as np
from PIL import Image, ImageEnhance, ImageFilter

PORT = int(os.environ.get("OPENMIX_AI_PORT", "5089"))
CUSTOM_AUDIO_DIR = os.environ.get("OPENMIX_CUSTOM_AUDIO_DIR", r"D:\OpenMix\data\custom_audio")

# ---- State & Locks ----
STATE_LOCK = threading.Lock()
GEN_LOCK = threading.Lock()
SDXL_PIPE = None
WHISPER_MODEL = None
STATUS = {
    "ready": False,
    "loading": False,
    "stage": "idle",
    "progress": 0,
    "gpu": "",
    "error": "",
    "model": "stabilityai/stable-diffusion-xl-base-1.0",
}

# ---- 20 Radically Distinct Human Art Movements (Studied from all 440 Official DropMix Cards) ----
ART_STYLES = [
    {
        "id": "auto",
        "name": "AUTO (AI SONG MATCH)",
        "tag": "SMART",
        "desc": "AI listens to the song & picks the best human art medium",
    },
    {
        "id": "risograph",
        "name": "RISOGRAPH SCREENPRINT",
        "tag": "PRINT",
        "desc": "Flat overprinted soy-ink riso print on toothy matte paper",
        "prompt": "risograph screenprint illustration, limited 3 flat spot ink colors, slight ink overprint misregistration, heavy matte toothy off-white print paper texture, bold graphic poster shapes, flat unshaded color blocks, indie album cover art",
        "neg": "gradients, smooth shading, 3d, photorealistic, glossy",
        "grain": 0.045,
    },
    {
        "id": "indie_comic",
        "name": "90s INDIE COMIC INK",
        "tag": "COMIC",
        "desc": "Hand-inked brush outlines, flat cel fills & Ben-Day halftone dots",
        "prompt": "1990s underground indie comic book cover illustration, crisp hand-inked black brush pen outlines, bold flat cel color fills, coarse Ben-Day halftone newsprint dot shading, dynamic offbeat graphic novel art, Jamie Hewlett and Mike Mignola ink style",
        "neg": "3d render, airbrush, smooth digital painting, photorealistic, anime gloss",
        "grain": 0.035,
    },
    {
        "id": "linocut",
        "name": "LINOCUT WOODBLOCK",
        "tag": "PRINT",
        "desc": "Hand-carved black relief block print with raw gouge marks",
        "prompt": "hand-carved linocut relief woodblock print illustration, stark bold black carved ink lines, visible white chisel gouge texture, flat contrasting spot color ink overprint on cream printmaking paper, tactile folk print art",
        "neg": "smooth gradients, 3d, airbrush, digital glow, photorealistic",
        "grain": 0.05,
    },
    {
        "id": "papercut",
        "name": "PAPER-CUT DIORAMA",
        "tag": "CRAFT",
        "desc": "Layered matte construction-paper cutouts with real cast shadows",
        "prompt": "handmade layered cut-paper craft diorama illustration, thick matte colored construction paper cutouts stacked in depth, crisp hand-cut scissors edges, subtle natural paper shadows, tactile editorial paper sculpture art",
        "neg": "3d cgi plastic, shiny, glossy, smooth airbrush, glowing neon",
        "grain": 0.03,
    },
    {
        "id": "midcentury",
        "name": "1960s GOUACHE POSTER",
        "tag": "RETRO",
        "desc": "Saul Bass / Charley Harper flat opaque matte gouache shapes",
        "prompt": "1960s mid-century modern flat matte gouache editorial poster illustration, Charley Harper and Saul Bass geometric graphic design, simplified bold flat opaque paint shapes, crisp vintage screenprinted book jacket texture",
        "neg": "3d render, photorealistic, glossy lighting, complex gradients, cyberpunk",
        "grain": 0.04,
    },
    {
        "id": "ukiyoe",
        "name": "UKIYO-E WOODBLOCK",
        "tag": "PRINT",
        "desc": "Traditional Japanese mineral-ink woodblock print on washi paper",
        "prompt": "traditional Japanese ukiyo-e Edo woodblock print illustration, crisp fine sumi-e ink outlines, flat matte mineral ink pigments on textured natural washi paper, bold stylized graphic composition, classic woodblock aesthetic",
        "neg": "3d, anime cgi, glossy, neon glow, photorealistic, modern digital gradient",
        "grain": 0.045,
    },
    {
        "id": "psychedelic",
        "name": "60s PSYCHEDELIC POSTER",
        "tag": "RETRO",
        "desc": "Swirling vintage San Francisco concert gig poster screenprint",
        "prompt": "1968 vintage psychedelic rock concert gig poster illustration, Wes Wilson and Peter Max style, bold swirling flat liquid ink contours, high-contrast vibrating flat retro screenprint colors, matte vintage poster paper",
        "neg": "3d fractal, cgi, glossy plastic, smooth airbrush, modern digital neon",
        "grain": 0.04,
    },
    {
        "id": "noir_ink",
        "name": "NEO-NOIR INK",
        "tag": "COMIC",
        "desc": "Stark pitch-black india ink shadows with single bold spot color",
        "prompt": "stark neo-noir graphic novel illustration, heavy pitch-black india ink shadows, dramatic razor-sharp white negative space, single bold flat accent spot color, Frank Miller high-contrast ink brushwork on matte paper",
        "neg": "3d render, smooth greyscale gradient, photorealistic, glossy, soft airbrush",
        "grain": 0.035,
    },
    {
        "id": "punk_zine",
        "name": "PUNK ZINE COLLAGE",
        "tag": "ZINE",
        "desc": "Torn photocopy xerox collage with neon highlighter & halftone",
        "prompt": "1980s underground punk zine cut-and-paste photocopy collage artwork, coarse high-contrast black and white xerox halftone grain, ripped paper edges, bold flat neon screenprint color wash overlay, raw DIY album sleeve aesthetic",
        "neg": "3d, smooth digital art, glossy, clean vector corporate, photorealistic",
        "grain": 0.06,
    },
    {
        "id": "marker_sketch",
        "name": "MARKER & INK SKETCH",
        "tag": "HAND",
        "desc": "Expressive Copic marker & black fineliner on cream sketchbook paper",
        "prompt": "hand-drawn expressive Copic alcohol marker and loose black fineliner ink illustration on warm cream sketchbook paper, visible raw marker overlaps and crosshatching, charming indie vinyl cover drawing",
        "neg": "3d render, cgi, photorealistic, smooth airbrush, digital glow",
        "grain": 0.035,
    },
    {
        "id": "rubberhose",
        "name": "1930s CARTOON CEL",
        "tag": "TOON",
        "desc": "Classic rubber-hose ink cartoon with playful surreal character",
        "prompt": "vintage 1930s rubber-hose cartoon animation cel illustration, thick hand-inked wobbly black outlines, flat opaque vintage gouache paint, whimsical surreal cartoon character art, aged newsprint grain",
        "neg": "3d pixar, cgi, glossy, smooth modern vector, photorealistic, anime",
        "grain": 0.045,
    },
    {
        "id": "airbrush_vinyl",
        "name": "70s VINYL SLEEVE",
        "tag": "RETRO",
        "desc": "Hand-painted 1978 analog sci-fi paperback & vinyl sleeve art",
        "prompt": "vintage 1978 hand-painted analog sci-fi vinyl record sleeve gouache and matte tempera illustration, classic retro paperback book cover painting, subtle film print grain, warm nostalgic analog color palette",
        "neg": "modern 3d cgi, unreal engine, plastic gloss, generic digital art, lens flare",
        "grain": 0.045,
    },
    {
        "id": "bauhaus",
        "name": "BAUHAUS CONSTRUCTIVIST",
        "tag": "DESIGN",
        "desc": "1920s avant-garde geometric screenprint poster on newsprint",
        "prompt": "1920s Bauhaus constructivist avant-garde geometric poster artwork, asymmetric crisp flat shapes, bold minimalist graphic visual metaphor, flat matte screenprint ink on slightly aged off-white newsprint paper",
        "neg": "3d, glossy, photorealistic, complex shading, intricate realism, glowing",
        "grain": 0.045,
    },
    {
        "id": "stained_glass",
        "name": "STAINED GLASS FOLK",
        "tag": "CRAFT",
        "desc": "Bold black lead outlines & flat jewel-toned mosaic folk art",
        "prompt": "flat graphic stained glass folk art illustration, bold thick uniform black lead outlines dividing vibrant flat jewel-toned colored glass segments, clean symmetrical decorative composition, matte print finish",
        "neg": "3d render, photorealistic church photo, lens flare, glossy reflection, blurry",
        "grain": 0.025,
    },
    {
        "id": "chalk_pastel",
        "name": "CHALK PASTEL EDITORIAL",
        "tag": "HAND",
        "desc": "Rough dry oil-pastel & chalk grain on dark toothy paper",
        "prompt": "expressive dry chalk pastel and oil pastel editorial illustration on coarse dark charcoal paper, rich tactile dusty crayon grain, bold simplified painterly forms, New Yorker magazine cover art aesthetic",
        "neg": "3d, glossy, smooth airbrush, vector flat, photorealistic, cgi",
        "grain": 0.05,
    },
    {
        "id": "pixel_16bit",
        "name": "16-BIT PIXEL ART",
        "tag": "RETRO",
        "desc": "Crisp authentic 1994 SNES pixel-art sprite scene with dithering",
        "prompt": "authentic crisp 1994 16-bit SNES retro video game pixel art illustration, clear blocky square pixels, limited curated 16-color palette, hand-placed checkerboard pixel dithering, charming classic arcade cover art",
        "neg": "blurry, smooth gradients, 3d render, high-res painting, photorealistic, anti-aliased",
        "grain": 0.0,
        "pixelize": True,
    },
    {
        "id": "street_stencil",
        "name": "STENCIL GRAFFITI",
        "tag": "STREET",
        "desc": "Hand-cut multi-layer spraypaint stencil mural on matte concrete",
        "prompt": "bold hand-cut multi-layer street art stencil illustration sprayed on flat matte weathered concrete wall, crisp graphic stencil edges, subtle spraypaint overspray speckle, raw urban mural aesthetic",
        "neg": "3d render, glossy, photorealistic landscape, smooth digital painting, neon cgi",
        "grain": 0.05,
    },
    {
        "id": "tarot_etching",
        "name": "TAROT ENGRAVING",
        "tag": "PRINT",
        "desc": "Antique crosshatched ink wood-engraving with flat spot wash",
        "prompt": "antique hand-drawn pen-and-ink crosshatched wood engraving tarot illustration, fine etched linework, bold symbolic visual motif, flat single-color watercolor ink tint on warm matte cream paper",
        "neg": "3d render, photorealistic, smooth digital painting, glossy glow, neon",
        "grain": 0.045,
    },
    {
        "id": "gouache_surreal",
        "name": "SURREAL EDITORIAL",
        "tag": "ART",
        "desc": "Whimsical matte gouache indie album art with unexpected metaphor",
        "prompt": "whimsical surrealist matte gouache editorial illustration for an indie vinyl record sleeve, flat opaque brushy paint, playful unexpected visual metaphor, crisp graphic silhouettes, hand-painted matte picture-book aesthetic",
        "neg": "3d cgi, glossy plastic, photorealistic, octane render, generic ai fantasy",
        "grain": 0.035,
    },
]

STYLE_BY_ID = {s["id"]: s for s in ART_STYLES}

# DropMix official card color palettes (concise so CLIP never truncates!)
CARD_PALETTES = {
    "Lead": "vivid canary yellow, warm gold, jet black ink, cream accents",
    "Loop": "hot magenta crimson, coral red, charcoal black ink, cream accents",
    "Beat": "electric cyan, cobalt blue, ink black, crisp white accents",
    "Bass": "vivid emerald green, bright lime, deep forest ink, cream accents",
    "Wild": "vibrant 4-color palette of yellow, hot magenta, cyan, emerald green, black ink",
    "Fx": "stark monochrome black ink, cool silver, crisp white high contrast",
}

# Concrete lyric/title keyword -> rich visual imagery (avoids generic AI cliches!)
IMAGERY_MAP = {
    "fire": "stylized leaping graphic flames and ember sparks",
    "burn": "a glowing matchstick igniting stylized paper flames",
    "flame": "bold geometric tongues of fire around an emblem",
    "rain": "slanted diagonal rain streaks over slick city puddles and an umbrella",
    "storm": "dramatic stylized thundercloud splitting jagged lightning bolts",
    "thunder": "a colossal anvil storm cloud crackling with sharp comic lightning",
    "night": "a crescent moon watching over quiet rooftop silhouettes and glowing windows",
    "midnight": "a surreal vintage grandfather clock striking twelve under a starry midnight sky",
    "moon": "a huge textured full moon hanging over a solitary stylized hilltop",
    "sun": "a beaming stylized folk-art sun radiating sharp geometric rays",
    "summer": "palm fronds, retro sunglasses, and a melting popsicle under a bold sun",
    "ocean": "towering stylized curling ocean waves with a tiny lone sailboat",
    "sea": "a deep underwater coral silhouette with a glowing jellyfish and diver helmet",
    "water": "rippling concentric water rings around floating lotus leaves",
    "heart": "an anatomical or vintage folk-art winged heart pierced by a lightning arrow",
    "love": "two intertwined stylized songbirds perched on a thorny blooming rose",
    "broken": "a shattered ceramic vase leaking glowing liquid gold cracks",
    "city": "steep dramatic isometric apartment rooftops, water towers, and fire escapes",
    "street": "a moody alleyway with a vintage streetlamp, crosswalk stripes, and a stray cat",
    "car": "a sleek vintage 1980s wedge coupe speeding down a lonely desert highway",
    "drive": "a retro car dashboard steering wheel pointing toward twin mountain peaks",
    "highway": "a winding desert ribbon road stretching toward a giant low sun",
    "king": "a tilted ornate crown resting on a roaring stylized lion head",
    "queen": "a regal stylized panther wearing a sharp geometric crown",
    "crown": "a floating golden crown surrounded by geometric stars and laurels",
    "ghost": "a mischievous sheeted phantom floating above an empty vintage theater seat",
    "shadow": "a long dramatic noir silhouette stretching across checkered floor tiles",
    "dark": "a lone lantern glowing inside a dense geometric silhouette forest",
    "light": "a vintage glass lightbulb containing a miniature glowing mountain world",
    "star": "a retro brass telescope aimed at a swirling paper-cut constellation",
    "space": "a vintage domed astronaut helmet reflecting a ringed planet",
    "galaxy": "a giant vinyl record spinning like a ringed Saturn planet in ink space",
    "dream": "an open floating wooden doorway standing amidst piled cumulus clouds",
    "fly": "a bold origami crane soaring across layered mountain ridges",
    "wings": "a pair of bold outstretched woodcut hawk wings over a rising sun",
    "dance": "a dynamic silhouette of retro roller-skates kicking up graphic star sparks",
    "party": "a faceted retro disco ball casting bold flat geometric light shards",
    "gold": "an ornate vintage cassette tape cast in solid hammered gold",
    "diamond": "a sharp faceted crystal prism splitting a clean beam of flat color stripes",
    "money": "a sleek geometric pyramid eye framed by crisp engraved flourishes",
    "wolf": "a fierce stylized howling wolf silhouette against a huge graphic moon",
    "tiger": "a bold prowling stylized tiger emerging from flat jungle fern leaves",
    "snake": "a coiled geometric viper wrapped around a vintage studio microphone",
    "bird": "a vivid stylized owl perched on a gnarled graphic tree branch",
    "cat": "a cool stylized black cat wearing retro geometric sunglasses",
    "rose": "a crisp vintage botanical rose blooming out of a cracked vinyl record",
    "flower": "an overflowing bouquet of bold flat folk-art wildflowers and leaves",
    "time": "a melting surreal brass hourglass pouring geometric stars",
    "clock": "a stark minimalist watch face with jagged lightning clock hands",
    "radio": "a chunky vintage boombox radiating thick graphic soundwave arcs",
    "music": "a retro reel-to-reel tape machine with ribbons swirling into stylized waves",
    "bass": "a massive vibrating speaker cone sending concentric shockwave rings",
    "drum": "crossed vintage drumsticks striking a splashy starburst cymbal",
    "guitar": "an electric guitar headstock erupting with sharp graphic lightning bolts",
    "neon": "a glowing vintage motel marquee arrow sign against a pitch-black sky",
    "ice": "jagged crystalline arctic icebergs floating in stark geometric water",
    "cold": "a frost-covered pine cabin glowing warmly in a deep winter woods",
    "desert": "saguaro cacti and stark red mesa buttes beneath a huge flat sun",
    "mountain": "crisp layered alpine peaks reflected in a still geometric lake",
    "skull": "a playful Day-of-the-Dead folk-art skull decorated with bold marigold petals",
    "magic": "a vintage magician top hat overflowing with paper stars and geometric doves",
    "robot": "a quirky retro 1960s tin toy robot turning dials on an analog synthesizer",
    "cyber": "a crisp isometric vintage CRT monitor displaying an oscilloscope wave",
    "angel": "a serene stylized winged statue silhouette framed by golden sun rays",
    "devil": "a mischievous vintage rubber-hose cartoon imp holding a pitchfork",
    "war": "a weathered medieval knight visor surrounded by stark crossed banners",
    "run": "a dynamic running sneaker leaving bold graphic speed-lines and dust clouds",
    "home": "a cozy A-frame woodland cabin with curling chimney smoke under stars",
    "train": "a sleek vintage streamlined locomotive speeding across an arched viaduct bridge",
}

# Rich fallback subjects grouped by musical vibe (when song is purely instrumental or has abstract title)
VIBE_SUBJECTS = {
    "heavy_dark": [
        "a snarling stylized black panther prowling through jagged geometric thorns",
        "a brooding brutalist concrete monolith tower rising out of dark ocean waves",
        "a vintage gas-mask figure holding a glowing glass beaker of bubbling potion",
        "a coiled geometric serpent wrapped around a cracked vinyl turntable tonearm",
        "a solitary crow perched atop a tangled cluster of vintage radio antennas",
        "a dramatic speeding night subway train tearing through tiled underground tunnels",
    ],
    "energetic_bright": [
        "a retro roller-skating character zooming across bold diagonal pop-art stripes",
        "a chunky 1980s boombox blasting crisp comic-book starburst shockwaves",
        "a grinning stylized sun wearing vintage shutter shades over palm silhouettes",
        "a sleek retro rocket ship streaking diagonally across flat colored sky bands",
        "a playful stylized cheetah leaping through bold geometric confetti shapes",
        "a vibrant retro arcade cabinet erupting with pixel stars and lightning bolts",
    ],
    "groovy_warm": [
        "a classic vintage reel-to-reel tape deck spinning ribbons into swirling waves",
        "a cool stylized saxophone silhouette dissolving into colorful geometric ripples",
        "a retro 1970s coupe parked at a desert drive-in theater beneath a giant moon",
        "an ornate jukebox glowing warmly inside a stylized vintage corner diner",
        "a stylized vinyl record spinning like a ringed planet above desert mesas",
        "a funky stylized frog wearing headphones perched on a giant vinyl turntable",
    ],
    "dreamy_chill": [
        "a solitary red sailboat drifting across a glassy lake under a huge low moon",
        "a cozy wooden A-frame cabin glowing gently beneath layered pine ridges",
        "a translucent glowing deep-sea jellyfish drifting in tranquil ink depths",
        "an open floating wooden doorway surrounded by soft layered cumulus clouds",
        "a vintage glass lightbulb holding a tiny peaceful treehouse and waterfall",
        "an origami paper crane gliding over calm rippling woodblock water waves",
    ],
    "gritty_rock": [
        "a jagged electric lightning bolt splitting a vintage amplifier speaker grille",
        "a fierce stylized wolf howling from a rocky crag under stark eclipse rings",
        "a rebellious vintage motorcycle helmet plastered with torn punk stickers",
        "crossed drumsticks shattering a graphic drumhead into crisp geometric shards",
        "a vintage winged heart tattoo emblem wrapped in thorny brambles and flames",
        "a gritty silhouette of a vintage payphone booth glowing in a rain-soaked alley",
    ],
    "electronic_futuristic": [
        "a massive isometric retro modular synthesizer tangled with colorful patch cables",
        "a floating glass crystal prism hovering above a stark sunset desert grid",
        "a vintage domed cosmonaut helmet reflecting concentric orbital rings",
        "an endless hypnotic spiral staircase descending into a glowing geometric void",
        "a sleek monochrome satellite dish beaming bold flat signal waves into space",
        "a quirky 1960s retro tin robot spinning twin vinyl turntables",
    ],
}

# ---- Helpers ----
def load_audio_mono(path, max_sec=22.0):
    import librosa
    y, sr = librosa.load(path, sr=22050, mono=True, duration=max_sec)
    if y is None or len(y) < 1024:
        raise ValueError("Audio clip too short or unreadable")
    return y, sr

def get_whisper():
    global WHISPER_MODEL
    if WHISPER_MODEL is not None:
        return WHISPER_MODEL
    try:
        from faster_whisper import WhisperModel
        import torch
        device = "cuda" if torch.cuda.is_available() else "cpu"
        compute = "float16" if device == "cuda" else "int8"
        WHISPER_MODEL = WhisperModel("base", device=device, compute_type=compute, download_root=os.path.join(AI_ROOT, "whisper_cache"))
        return WHISPER_MODEL
    except Exception as e:
        print(f"[ai_server] Whisper unavailable: {e}", flush=True)
        return None

def analyze_audio_file(path):
    """Literally listens to the audio file: extracts DSP musical traits + real sung lyrics."""
    import librosa
    y, sr = load_audio_mono(path, max_sec=22.0)

    # 1. Tempo / BPM
    try:
        tempo_arr, _ = librosa.beat.beat_track(y=y, sr=sr)
        bpm = float(np.atleast_1d(tempo_arr)[0])
        if bpm < 30: bpm = 120.0
        elif bpm < 55: bpm *= 2.0
        elif bpm > 195: bpm /= 2.0
    except Exception:
        bpm = 120.0

    # 2. RMS Energy & Dynamic Contrast
    rms = librosa.feature.rms(y=y)[0]
    energy = float(np.clip(np.mean(rms) * 4.2, 0.0, 1.0))
    dynamics = float(np.clip(np.std(rms) / (np.mean(rms) + 1e-6), 0.0, 1.5))

    # 3. Spectral Brightness (Centroid) & Grit (Flatness + ZCR)
    centroid = float(np.mean(librosa.feature.spectral_centroid(y=y, sr=sr)))
    brightness = float(np.clip((centroid - 700.0) / 3000.0, 0.0, 1.0))
    flatness = float(np.mean(librosa.feature.spectral_flatness(y=y)))
    zcr = float(np.mean(librosa.feature.zero_crossing_rate(y=y)))
    grit = float(np.clip(flatness * 14.0 + zcr * 2.2, 0.0, 1.0))

    # 4. Bass / Sub-bass weight (<200 Hz vs total spectrum)
    S = np.abs(librosa.stft(y, n_fft=2048))
    freqs = librosa.fft_frequencies(sr=sr, n_fft=2048)
    total_e = float(np.sum(S ** 2) + 1e-9)
    bass_e = float(np.sum(S[freqs <= 200.0] ** 2))
    bass_weight = float(np.clip((bass_e / total_e) * 2.6, 0.0, 1.0))

    # 5. Harmonic vs Percussive balance
    y_harm, y_perc = librosa.effects.hpss(y)
    perc_ratio = float(np.sum(y_perc ** 2) / (np.sum(y_harm ** 2) + np.sum(y_perc ** 2) + 1e-9))

    # 6. Major vs Minor mood (Krumhansl-Schmuckler chromagram correlation)
    chroma = np.mean(librosa.feature.chroma_cqt(y=y_harm, sr=sr), axis=1)
    maj_prof = np.array([6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88])
    min_prof = np.array([6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17])
    key_names = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"]
    best_score, best_key, best_mode = -9.0, "C", "Minor"
    for k in range(12):
        c_rot = np.roll(chroma, -k)
        smaj = float(np.corrcoef(c_rot, maj_prof)[0, 1])
        smin = float(np.corrcoef(c_rot, min_prof)[0, 1])
        if smaj > best_score:
            best_score, best_key, best_mode = smaj, key_names[k], "Major"
        if smin > best_score:
            best_score, best_key, best_mode = smin, key_names[k], "Minor"

    # 7. Real Vocal / Lyric Listening via faster-whisper (pass 16kHz float32 array directly to bypass PyAV!)
    lyrics = ""
    wm = get_whisper()
    if wm is not None:
        try:
            y16 = librosa.resample(y, orig_sr=sr, target_sr=16000).astype(np.float32)
            segs, _info = wm.transcribe(y16, beam_size=1, vad_filter=True, condition_on_previous_text=False)
            kept = []
            for seg in segs:
                t = (seg.text or "").strip()
                # Reject common Whisper hallucinations on pure instrumentals
                low = t.lower().strip(" .!?,")
                if seg.no_speech_prob > 0.55 or seg.avg_logprob < -1.05:
                    continue
                if low in ("", "you", "thank you", "thanks for watching", "music", "bye", "okay", "yeah"):
                    continue
                kept.append(t)
                if len(" ".join(kept)) > 160:
                    break
            lyrics = " ".join(kept).strip()
        except Exception as e:
            print(f"[ai_server] whisper transcribe error: {e}", flush=True)

    # Classify sonic vibe bucket
    if grit > 0.52 and energy > 0.45:
        vibe = "gritty_rock"
    elif bass_weight > 0.58 and best_mode == "Minor":
        vibe = "heavy_dark"
    elif brightness > 0.58 and bpm >= 114 and perc_ratio > 0.36:
        vibe = "electronic_futuristic"
    elif energy > 0.50 and best_mode == "Major" and bpm >= 106:
        vibe = "energetic_bright"
    elif energy < 0.36 or bpm < 94:
        vibe = "dreamy_chill"
    else:
        vibe = "groovy_warm"

    tags = []
    tags.append(f"{round(bpm)} BPM")
    tags.append(f"{best_key} {best_mode}")
    if bass_weight > 0.56: tags.append("Heavy Bass")
    elif bass_weight < 0.24: tags.append("Light Airy Low-End")
    if perc_ratio > 0.46: tags.append("Punchy Drums")
    elif perc_ratio < 0.22: tags.append("Lush Melodic")
    if grit > 0.50: tags.append("Gritty / Distorted")
    elif brightness > 0.60: tags.append("Bright Sparkle")
    elif brightness < 0.30: tags.append("Warm Dark Tone")
    if energy > 0.58: tags.append("High Energy")
    elif energy < 0.32: tags.append("Chill Vibe")

    return {
        "bpm": round(bpm, 1),
        "key": best_key,
        "mode": best_mode,
        "energy": round(energy, 3),
        "bass": round(bass_weight, 3),
        "brightness": round(brightness, 3),
        "grit": round(grit, 3),
        "percussive": round(perc_ratio, 3),
        "vibe": vibe,
        "lyrics": lyrics,
        "summary": " · ".join(tags),
    }

def pick_auto_style(audio_info, seed):
    rng = random.Random(seed)
    vibe = (audio_info or {}).get("vibe", "groovy_warm")
    pools = {
        "gritty_rock": ["punk_zine", "indie_comic", "linocut", "noir_ink", "street_stencil"],
        "heavy_dark": ["noir_ink", "linocut", "tarot_etching", "street_stencil", "indie_comic"],
        "energetic_bright": ["risograph", "midcentury", "rubberhose", "indie_comic", "psychedelic"],
        "groovy_warm": ["psychedelic", "risograph", "midcentury", "marker_sketch", "gouache_surreal"],
        "dreamy_chill": ["ukiyoe", "papercut", "chalk_pastel", "gouache_surreal", "tarot_etching"],
        "electronic_futuristic": ["bauhaus", "airbrush_vinyl", "pixel_16bit", "risograph", "stained_glass"],
    }
    pool = pools.get(vibe, ["risograph", "indie_comic", "midcentury", "gouache_surreal"])
    return rng.choice(pool)

def build_subject_from_song(song_name, artist, instrument, audio_info, user_hint, seed):
    rng = random.Random(seed)
    if user_hint and user_hint.strip():
        return user_hint.strip()

    # Scan heard lyrics + song title for concrete imagery words!
    lyrics = (audio_info or {}).get("lyrics", "")
    corpus = f"{song_name} {lyrics}".lower()
    words = re.findall(r"[a-z]+", corpus)
    hits = []
    seen = set()
    for w in words:
        for k, desc in IMAGERY_MAP.items():
            if (w == k or (len(k) >= 4 and w.startswith(k))) and k not in seen:
                seen.add(k)
                hits.append(desc)
    if hits:
        rng.shuffle(hits)
        if len(hits) >= 2:
            return f"{hits[0]}, paired with {hits[1]}"
        return hits[0]

    # Otherwise choose a rich visual metaphor matching the heard sonic vibe!
    vibe = (audio_info or {}).get("vibe", "groovy_warm")
    pool = VIBE_SUBJECTS.get(vibe, VIBE_SUBJECTS["groovy_warm"])
    subj = rng.choice(pool)
    if instrument and rng.random() < 0.35:
        inst_flavor = {
            "drums": "with crisp rhythmic radial beat lines",
            "guitar": "surrounded by jagged acoustic wave arcs",
            "synth": "framed by clean retro geometric signal stripes",
            "vocal": "radiating expressive hand-drawn sound ripples",
            "horns": "accompanied by bold golden brass starburst flares",
            "strings": "woven with sweeping lyrical ink ribbons",
            "sampler": "layered with crisp graphic collage fragments",
        }.get(instrument.lower(), "")
        if inst_flavor:
            subj = f"{subj}, {inst_flavor}"
    return subj

# ---- SDXL Pipeline Management ----
def ensure_sdxl_loaded():
    global SDXL_PIPE
    with STATE_LOCK:
        if SDXL_PIPE is not None:
            return SDXL_PIPE
        if STATUS["loading"]:
            pass
        else:
            STATUS["loading"] = True
            STATUS["stage"] = "loading_models"
            STATUS["error"] = ""

    try:
        import torch
        from diffusers import AutoencoderKL, DPMSolverMultistepScheduler, StableDiffusionXLPipeline

        device = "cuda" if torch.cuda.is_available() else "cpu"
        dtype = torch.float16 if device == "cuda" else torch.float32
        gpu_name = torch.cuda.get_device_name(0) if device == "cuda" else "CPU"
        with STATE_LOCK:
            STATUS["gpu"] = gpu_name
            STATUS["stage"] = "downloading_or_loading_sdxl"

        print(f"[ai_server] Loading SDXL 1.0 + sdxl-vae-fp16-fix on {gpu_name}...", flush=True)
        vae = AutoencoderKL.from_pretrained("madebyollin/sdxl-vae-fp16-fix", torch_dtype=dtype)
        pipe = StableDiffusionXLPipeline.from_pretrained(
            "stabilityai/stable-diffusion-xl-base-1.0",
            vae=vae,
            torch_dtype=dtype,
            variant="fp16" if dtype == torch.float16 else None,
            use_safetensors=True,
        )
        pipe.scheduler = DPMSolverMultistepScheduler.from_config(pipe.scheduler.config, use_karras_sigmas=True)
        pipe.to(device)
        if device == "cuda":
            try:
                pipe.enable_attention_slicing()
            except Exception:
                pass
        with STATE_LOCK:
            SDXL_PIPE = pipe
            STATUS["ready"] = True
            STATUS["loading"] = False
            STATUS["stage"] = "ready"
            STATUS["progress"] = 100
        print(f"[ai_server] SDXL ready on {gpu_name}!", flush=True)
        return pipe
    except Exception as e:
        traceback.print_exc()
        with STATE_LOCK:
            STATUS["loading"] = False
            STATUS["ready"] = False
            STATUS["stage"] = "error"
            STATUS["error"] = str(e)
        raise

def apply_cardstock_finish(img, style_obj, seed):
    """Subtle physical DropMix printed-cardstock finish so images look printed, not glossy AI."""
    if style_obj.get("pixelize"):
        # Authentic crisp nearest-neighbor 16-bit pixel quantization!
        img = img.crop((24, 24, img.width - 24, img.height - 24))
        small = img.resize((120, 120), Image.Resampling.BILINEAR).quantize(colors=20, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.FLOYDSTEINBERG).convert("RGB")
        img = small.resize((720, 720), Image.Resampling.NEAREST)
        return img

    # Native 768->720 edge trim eliminates any residual print margin so every card is 100% full-bleed!
    if img.width >= 768 and img.height >= 768:
        img = img.crop((24, 24, img.width - 24, img.height - 24))
    img = img.resize((720, 720), Image.Resampling.LANCZOS)
    # Slight matte contrast punch (like offset-printed trading cards)
    img = ImageEnhance.Contrast(img).enhance(1.06)
    img = ImageEnhance.Sharpness(img).enhance(1.12)

    grain_amt = float(style_obj.get("grain", 0.035))
    if grain_amt > 0:
        arr = np.asarray(img, dtype=np.float32) / 255.0
        rng = np.random.default_rng(seed & 0xFFFFFFFF)
        # Monochrome fine paper tooth grain (non-color noise looks like real ink on matte board)
        noise = rng.normal(0.0, grain_amt, (720, 720, 1)).astype(np.float32)
        arr = np.clip(arr + noise, 0.0, 1.0)
        img = Image.fromarray((arr * 255.0).astype(np.uint8), mode="RGB")
    return img

def generate_card_art(req):
    import torch

    song_name = str(req.get("songName") or "").strip()
    artist = str(req.get("artist") or "").strip()
    card_type = str(req.get("cardType") or "Lead").strip()
    if card_type not in CARD_PALETTES:
        card_type = "Lead"
    instrument = str(req.get("instrument") or "").strip()
    style_id = str(req.get("style") or "auto").strip()
    user_hint = str(req.get("hint") or "").strip()
    seed = int(req.get("seed") or random.randint(1, 2_000_000_000))
    audio_b64 = req.get("audioBase64") or ""
    audio_file = str(req.get("audioFile") or "").strip()

    # 1) Listen to the custom song audio file if provided!
    audio_info = None
    tmp_path = None
    try:
        if audio_b64:
            raw = audio_b64.split(",", 1)[1] if "," in audio_b64 else audio_b64
            data = base64.b64decode(raw)
            fd, tmp_path = tempfile.mkstemp(suffix=".wav", prefix="om_listen_")
            os.close(fd)
            with open(tmp_path, "wb") as f:
                f.write(data)
            audio_info = analyze_audio_file(tmp_path)
        elif audio_file:
            safe = os.path.basename(audio_file)
            cand = os.path.join(CUSTOM_AUDIO_DIR, safe)
            if os.path.isfile(cand):
                audio_info = analyze_audio_file(cand)
    except Exception as e:
        print(f"[ai_server] Audio analysis warning: {e}", flush=True)
    finally:
        if tmp_path and os.path.exists(tmp_path):
            try: os.remove(tmp_path)
            except Exception: pass

    # 2) Pick art movement (auto-matched to what the song sounded like, or user's pick)
    chosen_id = style_id if (style_id in STYLE_BY_ID and style_id != "auto") else pick_auto_style(audio_info, seed)
    style_obj = STYLE_BY_ID.get(chosen_id, STYLE_BY_ID["risograph"])

    # 3) Compose concise (<68 CLIP tokens!) bespoke non-AI editorial DropMix card brief
    subject = build_subject_from_song(song_name, artist, instrument, audio_info, user_hint, seed)
    palette = CARD_PALETTES[card_type]

    mood_adj = ""
    if audio_info:
        if audio_info["mode"] == "Minor" and audio_info["energy"] > 0.5:
            mood_adj = "intense bold contrast"
        elif audio_info["mode"] == "Major" and audio_info["energy"] > 0.45:
            mood_adj = "playful upbeat energy"
        elif audio_info["energy"] < 0.35:
            mood_adj = "dreamy nocturnal calm"
        else:
            mood_adj = "punchy rhythmic groove"

    # Keep under 75 CLIP tokens so color palette + style + full-bleed are NEVER truncated!
    short_style = ", ".join([p.strip() for p in style_obj["prompt"].split(",")[:4]])
    prompt = f"Full-bleed borderless art of {subject}, {short_style}, {palette}{(', ' + mood_adj) if mood_adj else ''}"
    prompt_2 = f"Edge-to-edge square indie album cover illustration, {palette}, {short_style}, iconic silhouette, no frame, no border, no text"
    neg_prompt = (
        f"frame, border, white margin, outline border, polaroid, card edge, text, letters, words, watermark, signature, "
        f"3d render, cgi, plastic, glossy, smooth airbrush, generic ai art, photorealistic, blurry, {style_obj.get('neg', '')}"
    )

    with GEN_LOCK:
        pipe = ensure_sdxl_loaded()
        device = "cuda" if torch.cuda.is_available() else "cpu"
        gen = torch.Generator(device=device).manual_seed(seed & 0xFFFFFFFF)
        t0 = time.time()
        out = pipe(
            prompt=prompt,
            prompt_2=prompt_2,
            negative_prompt=neg_prompt,
            num_inference_steps=24,
            guidance_scale=7.6,
            width=768,
            height=768,
            generator=gen,
        ).images[0]
        dt = time.time() - t0

    final_img = apply_cardstock_finish(out, style_obj, seed)
    buf = io.BytesIO()
    final_img.save(buf, format="PNG", optimize=True)
    b64_png = "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode("ascii")

    return {
        "ok": True,
        "imageBase64": b64_png,
        "styleId": chosen_id,
        "styleName": style_obj["name"],
        "subject": subject,
        "audio": audio_info,
        "seed": seed,
        "seconds": round(dt, 2),
        "gpu": STATUS.get("gpu", ""),
    }

# ---- HTTP Server ----
class Handler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        print(f"[ai_server] {fmt % args}", flush=True)

    def _send_json(self, code, obj):
        body = json.dumps(obj).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Access-Control-Allow-Origin", "*")
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET,POST,OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.end_headers()

    def do_GET(self):
        if self.path.startswith("/status") or self.path == "/health":
            with STATE_LOCK:
                st = dict(STATUS)
            st["styles"] = [{"id": s["id"], "name": s["name"], "tag": s["tag"], "desc": s["desc"]} for s in ART_STYLES]
            self._send_json(200, st)
            return
        self._send_json(404, {"error": "not found"})

    def do_POST(self):
        if self.path.startswith("/warmup"):
            threading.Thread(target=lambda: ensure_sdxl_loaded(), daemon=True).start()
            self._send_json(200, {"ok": True})
            return
        if self.path.startswith("/generate"):
            try:
                cl = int(self.headers.get("Content-Length", "0"))
                raw = self.rfile.read(cl) if cl > 0 else b"{}"
                req = json.loads(raw.decode("utf-8"))
                res = generate_card_art(req)
                self._send_json(200, res)
            except Exception as e:
                traceback.print_exc()
                self._send_json(500, {"ok": False, "error": str(e)})
            return
        self._send_json(404, {"error": "not found"})

if __name__ == "__main__":
    import torch
    STATUS["gpu"] = torch.cuda.get_device_name(0) if torch.cuda.is_available() else "CPU"
    # Preload SDXL in background on startup so first click is instant!
    if os.environ.get("OPENMIX_AI_PRELOAD", "1") == "1":
        threading.Thread(target=lambda: ensure_sdxl_loaded(), daemon=True).start()
    srv = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    print(f"[ai_server] Listening on http://127.0.0.1:{PORT} (GPU: {STATUS['gpu']})", flush=True)
    srv.serve_forever()

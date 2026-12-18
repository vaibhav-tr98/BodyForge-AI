"""Deterministic multi-platform brand icon & splash generator for BodyForge AI.

Reads only the approved master PNG (client/assets/branding/bodyforge-app-icon-master.png)
and generates Web/PWA, Android, and iOS icon and splash assets without altering the source file.
"""

from __future__ import annotations

import hashlib
import json
from pathlib import Path
import sys
from typing import Iterable

try:
    from PIL import Image, ImageChops, ImageDraw, ImageFilter
except ImportError as exc:  # pragma: no cover - guarded by wrapper script
    print(
        f"ERROR: Python Pillow (PIL) is required to generate icons: {exc}",
        file=sys.stderr,
    )
    sys.exit(2)

CLIENT_DIR = Path(__file__).resolve().parent.parent
MASTER_PNG = CLIENT_DIR / "assets" / "branding" / "bodyforge-app-icon-master.png"
PUBLIC_DIR = CLIENT_DIR / "public"
ANDROID_RES_DIR = CLIENT_DIR / "android" / "app" / "src" / "main" / "res"
IOS_ASSETS_DIR = CLIENT_DIR / "ios" / "App" / "App" / "Assets.xcassets"

DARK_BACKGROUND_RGB = (0, 0, 0)
LANCZOS = Image.Resampling.LANCZOS

ANDROID_DENSITIES: dict[str, dict[str, int]] = {
    "mdpi": {"launcher": 48, "adaptive": 108},
    "hdpi": {"launcher": 72, "adaptive": 162},
    "xhdpi": {"launcher": 96, "adaptive": 216},
    "xxhdpi": {"launcher": 144, "adaptive": 324},
    "xxxhdpi": {"launcher": 192, "adaptive": 432},
}

ANDROID_SPLASH_SIZES: dict[str, tuple[int, int]] = {
    "drawable": (480, 320),
    "drawable-land-mdpi": (480, 320),
    "drawable-land-hdpi": (800, 480),
    "drawable-land-xhdpi": (1280, 720),
    "drawable-land-xxhdpi": (1600, 960),
    "drawable-land-xxxhdpi": (1920, 1280),
    "drawable-port-mdpi": (320, 480),
    "drawable-port-hdpi": (480, 800),
    "drawable-port-xhdpi": (720, 1280),
    "drawable-port-xxhdpi": (960, 1600),
    "drawable-port-xxxhdpi": (1280, 1920),
}

# Measured max radial distance of the master PNG's glowing green squircle border is 0.5408 * W.
# Scale factors below keep the complete border inside each target's safe zone:
# - PWA maskable safe circle radius = 0.40 * W => 0.72 * 0.5408 = 0.3894 < 0.40
# - Android round launcher disc radius = 0.46 * W => 0.78 * 0.5408 = 0.4218 < 0.46
# - Android adaptive 66dp safe circle radius = 0.30556 * W => 0.55 * 0.5408 = 0.2974 < 0.30556
PWA_MASKABLE_SCALE = 0.72
ANDROID_ROUND_SCALE = 0.74
ANDROID_ROUND_DISC_RATIO = 0.92
ANDROID_ADAPTIVE_FOREGROUND_SCALE = 0.55


def assert_safe_output_path(output_path: Path) -> None:
    resolved_master = MASTER_PNG.resolve()
    resolved_target = output_path.resolve()
    if resolved_target == resolved_master:
        raise RuntimeError(f"Refusing to overwrite master PNG: {resolved_target}")
    if CLIENT_DIR.resolve() not in resolved_target.parents:
        raise RuntimeError(f"Refusing to write outside client/: {resolved_target}")


def load_validated_master() -> tuple[Image.Image, str]:
    if not MASTER_PNG.is_file():
        raise FileNotFoundError(
            f"Missing approved master brand PNG at {MASTER_PNG}"
        )

    raw_bytes = MASTER_PNG.read_bytes()
    sha256 = hashlib.sha256(raw_bytes).hexdigest()

    # Verify structural integrity before decoding pixels
    with Image.open(MASTER_PNG) as probe:
        probe.verify()

    with Image.open(MASTER_PNG) as src:
        if src.format != "PNG":
            raise ValueError(f"Master icon must be PNG, got {src.format}")
        if src.width != src.height or src.width < 1024:
            raise ValueError(
                f"Master icon must be square and >= 1024px, got {src.size}"
            )
        master_rgb = src.convert("RGB")
        master_rgb.load()

    return master_rgb, sha256


def save_deterministic_png(image: Image.Image, output_path: Path) -> None:
    assert_safe_output_path(output_path)
    output_path.parent.mkdir(parents=True, exist_ok=True)
    # Use fixed compression level and omit metadata chunks for byte-identical output
    image.save(
        output_path,
        format="PNG",
        compress_level=9,
        optimize=False,
    )


def save_deterministic_ico(master_rgb: Image.Image, output_path: Path) -> None:
    assert_safe_output_path(output_path)
    output_path.parent.mkdir(parents=True, exist_ok=True)
    # Resize crisp multi-resolution images cleanly via Pillow's append_images ICO support
    icon_48 = master_rgb.resize((48, 48), LANCZOS).convert("RGBA")
    icon_32 = master_rgb.resize((32, 32), LANCZOS).convert("RGBA")
    icon_16 = master_rgb.resize((16, 16), LANCZOS).convert("RGBA")
    icon_48.save(
        output_path,
        format="ICO",
        sizes=[(48, 48), (32, 32), (16, 16)],
        append_images=[icon_32, icon_16],
    )


def render_centered_on_dark(
    master_rgb: Image.Image,
    canvas_width: int,
    canvas_height: int,
    icon_box_size: int,
) -> Image.Image:
    canvas = Image.new("RGB", (canvas_width, canvas_height), DARK_BACKGROUND_RGB)
    resized = master_rgb.resize((icon_box_size, icon_box_size), LANCZOS)
    offset_x = (canvas_width - icon_box_size) // 2
    offset_y = (canvas_height - icon_box_size) // 2
    canvas.paste(resized, (offset_x, offset_y))
    return canvas


def build_rounded_squircle_mask(size: int, margin_ratio: float, corner_ratio: float) -> Image.Image:
    """Create a 4x supersampled opaque-core mask preserving edge fade outside the green border."""
    scale = 4
    hi = size * scale
    mask = Image.new("L", (hi, hi), 0)
    draw = ImageDraw.Draw(mask)
    inset = round(hi * margin_ratio)
    radius = round((hi - 2 * inset) * corner_ratio)
    draw.rounded_rectangle(
        [(inset, inset), (hi - inset - 1, hi - inset - 1)],
        radius=radius,
        fill=255,
    )
    # Slight feather solely in the pure-black outer margin (well outside the green border)
    feathered = mask.filter(ImageFilter.GaussianBlur(radius=scale * 1.5))
    return feathered.resize((size, size), LANCZOS)


def render_android_round_icon(master_rgb: Image.Image, size: int) -> Image.Image:
    scale = 4
    hi = size * scale
    # Fill dark disc inside circular silhouette so corners outside the circle are transparent
    dark_canvas = render_centered_on_dark(
        master_rgb,
        hi,
        hi,
        round(hi * ANDROID_ROUND_SCALE),
    ).convert("RGBA")

    disc_mask = Image.new("L", (hi, hi), 0)
    draw = ImageDraw.Draw(disc_mask)
    margin = round(hi * (1.0 - ANDROID_ROUND_DISC_RATIO) / 2.0)
    draw.ellipse([(margin, margin), (hi - margin - 1, hi - margin - 1)], fill=255)
    dark_canvas.putalpha(disc_mask)
    return dark_canvas.resize((size, size), LANCZOS)


def render_android_adaptive_foreground(master_rgb: Image.Image, size: int) -> Image.Image:
    icon_size = round(size * ANDROID_ADAPTIVE_FOREGROUND_SCALE)
    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))

    # Build foreground RGBA with 100% opacity across the entire emblem interior & border,
    # while fading pure-black outer periphery pixels smoothly by glow intensity so there
    # is no dark halo on transparent backgrounds and seamless compositing on #000000.
    resized_rgb = master_rgb.resize((icon_size, icon_size), LANCZOS).convert("RGBA")
    core_mask = build_rounded_squircle_mask(icon_size, margin_ratio=0.062, corner_ratio=0.22)
    r_ch, g_ch, b_ch, _ = resized_rgb.split()
    max_channel = ImageChops.lighter(r_ch, ImageChops.lighter(g_ch, b_ch))
    glow_alpha = max_channel.point(lambda v: min(255, v * 8))
    alpha = ImageChops.lighter(core_mask, glow_alpha)
    resized_rgb.putalpha(alpha)

    offset = (size - icon_size) // 2
    canvas.paste(resized_rgb, (offset, offset), resized_rgb)
    return canvas


def generate_web_and_pwa(master_rgb: Image.Image) -> list[dict[str, object]]:
    outputs: list[dict[str, object]] = []

    ico_path = PUBLIC_DIR / "favicon.ico"
    save_deterministic_ico(master_rgb, ico_path)
    outputs.append({"path": str(ico_path.relative_to(CLIENT_DIR)), "sizes": [16, 32, 48]})

    square_targets: Iterable[tuple[str, int, float]] = [
        ("favicon.png", 32, 1.0),
        ("apple-touch-icon.png", 180, 1.0),
        ("pwa-192x192.png", 192, 1.0),
        ("pwa-512x512.png", 512, 1.0),
        ("pwa-192x192-maskable.png", 192, PWA_MASKABLE_SCALE),
        ("pwa-512x512-maskable.png", 512, PWA_MASKABLE_SCALE),
    ]

    for filename, dim, scale in square_targets:
        out_path = PUBLIC_DIR / filename
        if scale == 1.0:
            img = master_rgb.resize((dim, dim), LANCZOS)
        else:
            img = render_centered_on_dark(master_rgb, dim, dim, round(dim * scale))
        save_deterministic_png(img, out_path)
        outputs.append({"path": str(out_path.relative_to(CLIENT_DIR)), "size": [dim, dim], "mode": img.mode})

    return outputs


def generate_android_assets(master_rgb: Image.Image) -> list[dict[str, object]]:
    outputs: list[dict[str, object]] = []

    for density, dims in ANDROID_DENSITIES.items():
        mipmap_dir = ANDROID_RES_DIR / f"mipmap-{density}"
        launcher_px = dims["launcher"]
        adaptive_px = dims["adaptive"]

        # Standard legacy launcher icon
        std_icon = master_rgb.resize((launcher_px, launcher_px), LANCZOS)
        std_path = mipmap_dir / "ic_launcher.png"
        save_deterministic_png(std_icon, std_path)
        outputs.append({"path": str(std_path.relative_to(CLIENT_DIR)), "size": [launcher_px, launcher_px]})

        # Round launcher icon with safe-area circular padding
        round_icon = render_android_round_icon(master_rgb, launcher_px)
        round_path = mipmap_dir / "ic_launcher_round.png"
        save_deterministic_png(round_icon, round_path)
        outputs.append({"path": str(round_path.relative_to(CLIENT_DIR)), "size": [launcher_px, launcher_px]})

        # Adaptive foreground with strict 66dp/108dp safe-area inset
        fg_icon = render_android_adaptive_foreground(master_rgb, adaptive_px)
        fg_path = mipmap_dir / "ic_launcher_foreground.png"
        save_deterministic_png(fg_icon, fg_path)
        outputs.append({"path": str(fg_path.relative_to(CLIENT_DIR)), "size": [adaptive_px, adaptive_px]})

        # Adaptive dark background layer
        bg_icon = Image.new("RGB", (adaptive_px, adaptive_px), DARK_BACKGROUND_RGB)
        bg_path = mipmap_dir / "ic_launcher_background.png"
        save_deterministic_png(bg_icon, bg_path)
        outputs.append({"path": str(bg_path.relative_to(CLIENT_DIR)), "size": [adaptive_px, adaptive_px]})

    # Update all Android splash PNGs to dark BodyForge AI branding (removing Capacitor blue X)
    for folder, (w, h) in ANDROID_SPLASH_SIZES.items():
        emblem_px = round(min(w, h) * 0.40)
        splash_img = render_centered_on_dark(master_rgb, w, h, emblem_px)
        splash_path = ANDROID_RES_DIR / folder / "splash.png"
        save_deterministic_png(splash_img, splash_path)
        outputs.append({"path": str(splash_path.relative_to(CLIENT_DIR)), "size": [w, h]})

    return outputs


def generate_ios_assets(master_rgb: Image.Image) -> list[dict[str, object]]:
    outputs: list[dict[str, object]] = []

    appicon_dir = IOS_ASSETS_DIR / "AppIcon.appiconset"
    appicon_path = appicon_dir / "AppIcon-512@2x.png"
    # iOS App Store icon must be 1024x1024 opaque RGB (no alpha channel)
    appicon_img = master_rgb.resize((1024, 1024), LANCZOS).convert("RGB")
    save_deterministic_png(appicon_img, appicon_path)
    outputs.append({"path": str(appicon_path.relative_to(CLIENT_DIR)), "size": [1024, 1024], "mode": appicon_img.mode})

    contents_path = appicon_dir / "Contents.json"
    assert_safe_output_path(contents_path)
    contents_payload = {
        "images": [
            {
                "filename": "AppIcon-512@2x.png",
                "idiom": "universal",
                "platform": "ios",
                "size": "1024x1024",
            }
        ],
        "info": {
            "author": "xcode",
            "version": 1,
        },
    }
    contents_path.write_text(json.dumps(contents_payload, indent=2) + "\n", encoding="utf-8")

    # Update iOS LaunchScreen Splash.imageset to dark BodyForge AI branding (removing Capacitor blue X)
    splash_dir = IOS_ASSETS_DIR / "Splash.imageset"
    ios_splash = render_centered_on_dark(master_rgb, 2732, 2732, 768)
    for name in ("splash-2732x2732.png", "splash-2732x2732-1.png", "splash-2732x2732-2.png"):
        sp_path = splash_dir / name
        save_deterministic_png(ios_splash, sp_path)
        outputs.append({"path": str(sp_path.relative_to(CLIENT_DIR)), "size": [2732, 2732]})

    return outputs


def main() -> None:
    master_rgb, sha256_before = load_validated_master()

    web_outputs = generate_web_and_pwa(master_rgb)
    android_outputs = generate_android_assets(master_rgb)
    ios_outputs = generate_ios_assets(master_rgb)

    sha256_after = hashlib.sha256(MASTER_PNG.read_bytes()).hexdigest()
    if sha256_after != sha256_before:
        raise RuntimeError("Master PNG checksum changed unexpectedly!")

    summary = {
        "master": {
            "path": str(MASTER_PNG.relative_to(CLIENT_DIR)),
            "size": [master_rgb.width, master_rgb.height],
            "sha256": sha256_after,
        },
        "generatedCount": len(web_outputs) + len(android_outputs) + len(ios_outputs),
        "web": web_outputs,
        "androidCount": len(android_outputs),
        "ios": ios_outputs,
    }
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()

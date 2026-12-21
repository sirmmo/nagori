#!/usr/bin/env python3
"""Draws the achievements' badges (game/achievements/*.png): a lantern-red ring and one kanji, in
DotGothic16 (SIL OFL 1.1; the glyphs are rendered into the pictures). Needs Pillow and the font
(FONT, default the copy in ../izakaya-di-mezzanotte/fonts)."""
import os
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FONT = os.environ.get("FONT", os.path.join(ROOT, "..", "izakaya-di-mezzanotte", "fonts", "DotGothic16-Regular.ttf"))
BADGES = {
    "first-night": ("暖", "#c8341f"), "first-week": ("週", "#e7b54a"), "clean-asl": ("清", "#7fb069"),
    "full-house": ("満", "#c8341f"), "regulars": ("常", "#e7b54a"), "ottavio": ("駅", "#31407a"),
    "tatami": ("畳", "#7fb069"), "street": ("灯", "#c8341f"), "tea": ("茶", "#7fb069"),
    "quiet": ("静", "#31407a"), "hundred": ("百", "#e7b54a"), "upstairs": ("階", "#31407a"),
}
font = ImageFont.truetype(FONT, 84)
for name, (glyph, ring) in BADGES.items():
    im = Image.new("RGBA", (128, 128), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.ellipse((4, 4, 124, 124), fill="#1d1826", outline=ring, width=8)
    w = d.textlength(glyph, font=font)
    d.text(((128 - w) / 2, 12), glyph, font=font, fill="#f3ead8")
    im.save(os.path.join(ROOT, "game", "achievements", name + ".png"))
print(len(BADGES), "badges")

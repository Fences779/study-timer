#!/usr/bin/env python3
"""生成学习计时的 PWA / iOS 图标。运行：python icons/make_icons.py"""

from __future__ import annotations

from pathlib import Path

from PIL import Image, ImageDraw

SIZE = 1024
BG = (46, 93, 73, 255)
FG = (244, 242, 236, 255)
BASE = Path(__file__).resolve().parent


def draw_icon(radius: int) -> Image.Image:
    image = Image.new("RGBA", (SIZE, SIZE), BG)
    draw = ImageDraw.Draw(image)

    cx = cy = SIZE // 2
    scale = radius / 250.0

    # 表盘
    line_width = max(1, round(46 * scale))
    draw.ellipse(
        [cx - radius, cy - radius, cx + radius, cy + radius],
        outline=FG,
        width=line_width,
    )

    # 10:10 的指针，末端补圆点模拟圆角线帽
    hand_width = max(1, round(34 * scale))
    hour_end = (cx - round(65 * scale), cy - round(113 * scale))
    minute_end = (cx + round(92 * scale), cy - round(160 * scale))
    for end in (hour_end, minute_end):
        draw.line([(cx, cy), end], fill=FG, width=hand_width)
        cap = hand_width // 2
        draw.ellipse(
            [end[0] - cap, end[1] - cap, end[0] + cap, end[1] + cap],
            fill=FG,
        )

    center = round(24 * scale)
    draw.ellipse([cx - center, cy - center, cx + center, cy + center], fill=FG)
    return image


def save(image: Image.Image, name: str, size: int) -> None:
    image.resize((size, size), Image.Resampling.LANCZOS).save(BASE / name, optimize=True)


def main() -> None:
    standard = draw_icon(250)
    save(standard, "icon-192.png", 192)
    save(standard, "icon-512.png", 512)
    save(standard, "apple-touch-icon.png", 180)
    save(standard, "favicon-32.png", 32)

    # maskable 图标把内容收进中间 80% 的安全区
    maskable = draw_icon(205)
    save(maskable, "icon-maskable-512.png", 512)
    print("图标已生成：", BASE)


if __name__ == "__main__":
    main()

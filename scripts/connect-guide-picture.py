#!/usr/bin/env python3
"""One raw screenshot into one picture of a connection guide (TASKS-TEDI 141).

    python scripts/connect-guide-picture.py picture.json

Covers what is private, cuts the picture out, writes
public/connect-guide/<connection>/<step>.webp and its entry in
public/connect-guide/index.json. The step then shows it by itself.
docs/CONNECT-GUIDE-PICTURES.md says which pictures are still to take.

picture.json is one picture, or a list of them. Every box is
[left, top, width, height] in pixels of the raw screenshot:

    {
      "raw": "stripe-start.png",
      "connection": "stripe",
      "step": "start",
      "crop": [0, 90, 2880, 1800],
      "density": 2,
      "taken": "2026-12-28",
      "cover": [
        { "box": [40, 110, 300, 44], "text": "Your business" },
        { "box": [900, 700, 420, 36], "fill": "#ffffff" }
      ],
      "marks": [[2310, 420, 260, 64]],
      "also": [["own_app.meta_ads", "start"]]
    }

  raw      beside the JSON file, or a full path. It is only read.
  step     the step's id in components/connections/guide-data.ts; ".phone",
           ".mac", ".windows" or ".linux" after it for that device's own screen.
  density  how many of its pixels make one of the page's: 2 from a sharp screen.
  cover    painted over before anything is cut or written. The colour around the
           box unless "fill" is given; "text" is written in its place.
  marks    the places to press, in the order they are pressed.
  also     other guides that pass the same screen and show the same file.

A picture that is already there is kept unless --replace is given. Needs Pillow.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from collections import Counter
from datetime import date
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

# As the pictures that are there: none wider, and about 20 to 80 KB each.
WIDEST = 1568
QUALITY = 82

CONNECTION = re.compile(r"[a-z0-9_]+(\.[a-z0-9_]+)?")
STEP = re.compile(r"[a-z0-9_]+(\.(windows|mac|linux|phone))?")
KNOWN = {"raw", "connection", "step", "crop", "density", "taken", "cover", "marks", "also"}


class Wrong(Exception):
    """Something in the JSON file, said so that it can be put right."""


def box_of(value: object, what: str, within: tuple[int, int, int, int]) -> tuple[int, int, int, int]:
    """[left, top, width, height] as (left, top, right, bottom), and inside another box."""
    if (
        not isinstance(value, list)
        or len(value) != 4
        or any(isinstance(n, bool) or not isinstance(n, int) for n in value)
    ):
        raise Wrong(f"{what}: give [left, top, width, height] in whole pixels")
    x, y, w, h = value
    if w <= 0 or h <= 0:
        raise Wrong(f"{what}: it has no size")
    left, top, right, bottom = within
    if x < left or y < top or x + w > right or y + h > bottom:
        raise Wrong(f"{what}: {value} is not all inside {[left, top, right - left, bottom - top]}")
    return x, y, x + w, y + h


def around(image: Image.Image, box: tuple[int, int, int, int]) -> tuple[int, int, int]:
    """The colour most of the pixels round a box have."""
    x0, y0, x1, y1 = box
    ring = [(x, y) for x in range(x0 - 1, x1 + 1) for y in (y0 - 1, y1)]
    ring += [(x, y) for y in range(y0, y1) for x in (x0 - 1, x1)]
    inside = [p for p in ring if 0 <= p[0] < image.width and 0 <= p[1] < image.height]
    if not inside:
        return (255, 255, 255)
    return Counter(image.getpixel(p) for p in inside).most_common(1)[0][0]


def cover(image: Image.Image, spec: object, at: int) -> None:
    what = f"cover {at}"
    if not isinstance(spec, dict) or not set(spec) <= {"box", "fill", "text"}:
        raise Wrong(f'{what}: give {{"box": [...]}}, with "fill" and "text" if wanted')
    box = box_of(spec.get("box"), what, (0, 0, image.width, image.height))
    draw = ImageDraw.Draw(image)
    fill = spec.get("fill") or around(image, box)
    try:
        draw.rectangle((box[0], box[1], box[2] - 1, box[3] - 1), fill=fill)
    except ValueError as e:
        raise Wrong(f"{what}: {e}") from e
    text = spec.get("text")
    if not text:
        return
    size = max(8, round((box[3] - box[1]) * 0.62))
    while True:
        try:
            font = ImageFont.truetype("arial.ttf", size)
        except OSError:
            font = ImageFont.load_default(size)
        if size <= 8 or draw.textlength(text, font=font) <= box[2] - box[0]:
            break
        size -= 1
    back = image.getpixel((box[0], box[1]))
    dark = sum(back) < 3 * 128
    middle = (box[1] + box[3]) / 2
    draw.text((box[0], middle), text, font=font, anchor="lm", fill="#f2f2f2" if dark else "#2b2b2b")


def share(n: float) -> float | int:
    return round(n, 4)


def picture(spec: object, beside: Path, root: Path, index: dict, replace: bool) -> str:
    if not isinstance(spec, dict):
        raise Wrong("a picture is an object in braces")
    if set(spec) - KNOWN:
        raise Wrong(f"not known: {', '.join(sorted(set(spec) - KNOWN))}")
    connection, step = str(spec.get("connection", "")), str(spec.get("step", ""))
    places = [(connection, step), *[tuple(a) for a in spec.get("also", [])]]
    for place in places:
        if len(place) != 2 or not CONNECTION.fullmatch(place[0]) or not STEP.fullmatch(place[1]):
            raise Wrong(f"no such connection and step: {place}")
        if place[1] in index.get(place[0], {}) and not replace:
            raise Wrong(f"{'/'.join(place)} has its picture already; --replace to change it")

    taken = str(spec.get("taken", date.today().isoformat()))
    try:
        ok = date.fromisoformat(taken).isoformat() == taken and taken <= date.today().isoformat()
    except ValueError:
        ok = False
    if not ok:
        raise Wrong(f"taken: {taken} is no day until today, as 2026-12-28")
    density = spec.get("density", 1)
    if isinstance(density, bool) or not isinstance(density, (int, float)) or not 1 <= density <= 3:
        raise Wrong("density: from 1 to 3")

    raw = beside / str(spec.get("raw", ""))
    if not raw.is_file():
        raise Wrong(f"raw: no file {raw}")
    with Image.open(raw) as opened:
        image = opened.convert("RGB")
    whole = [0, 0, image.width, image.height]
    crop = box_of(spec.get("crop", whole), "crop", (0, 0, image.width, image.height))
    given = spec.get("marks")
    if not isinstance(given, list) or not given:
        raise Wrong("marks: at least one place to press")
    marks = [box_of(m, f"mark {i}", crop) for i, m in enumerate(given, 1)]

    for i, c in enumerate(spec.get("cover", []), 1):
        cover(image, c, i)
    image = image.crop(crop)
    wide, high = image.size
    by = min(1.0, WIDEST / wide)
    if by < 1:
        image = image.resize((WIDEST, round(high * by)), Image.Resampling.LANCZOS)
    # A smaller picture of the same page has fewer pixels to each of the page's.
    density = max(1, round(density * by, 2))

    src = f"/connect-guide/{connection}/{step}.webp"
    file = root / "public" / src.lstrip("/")
    if file.exists() and not replace:
        raise Wrong(f"{file} is there already; --replace to change it")
    file.parent.mkdir(parents=True, exist_ok=True)
    image.save(file, "WEBP", quality=QUALITY, method=6, exif=b"", icc_profile=b"")

    entry: dict = {"src": src, "w": image.width, "h": image.height}
    if density != 1:
        entry["density"] = int(density) if density == int(density) else density
    entry["taken"] = taken
    entry["marks"] = [
        {
            "x": share((x0 - crop[0]) / wide),
            "y": share((y0 - crop[1]) / high),
            "w": share((x1 - x0) / wide),
            "h": share((y1 - y0) / high),
            "n": n,
        }
        for n, (x0, y0, x1, y1) in enumerate(marks, 1)
    ]
    for name, id_ in places:
        before = index.setdefault(name, {}).get(id_, {})
        # Words of its own for the picture stay with the step.
        words = {"alt_key": before["alt_key"]} if "alt_key" in before else {}
        index[name][id_] = {**entry, **words}

    note = "" if 1.45 <= wide / high <= 1.75 else "; its shape is far from 16 by 10"
    size = file.stat().st_size / 1024
    return f"{src}  {image.width} by {image.height}, {size:.0f} KB, {len(marks)} marks{note}"


def main() -> int:
    parser = argparse.ArgumentParser(description="One raw screenshot into a guide's picture.")
    parser.add_argument("json", type=Path, help="the picture, or a list of them")
    parser.add_argument("--replace", action="store_true", help="change a picture that is there")
    parser.add_argument("--root", type=Path, default=Path(__file__).resolve().parent.parent)
    args = parser.parse_args()

    listed = args.root / "public" / "connect-guide" / "index.json"
    try:
        given = json.loads(args.json.read_text(encoding="utf-8"))
        index = json.loads(listed.read_text(encoding="utf-8"))
        for spec in given if isinstance(given, list) else [given]:
            said = picture(spec, args.json.resolve().parent, args.root, index, args.replace)
            # Listed after its file is there, one by one: a fault later leaves these right.
            text = json.dumps(index, indent=2, ensure_ascii=False) + "\n"
            listed.write_text(text, encoding="utf-8", newline="\n")
            print(said)
    except (Wrong, OSError, json.JSONDecodeError) as e:
        print(f"Not made: {e}", file=sys.stderr)
        return 1
    print("Open each one and look for a name, an email or a key before it goes in.")
    return 0


if __name__ == "__main__":
    sys.exit(main())

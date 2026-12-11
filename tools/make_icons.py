"""
Generates the Suraksha brand assets (icon, splash, adaptive icon, favicon).

Pure standard library - no Pillow required:

    python tools/make_icons.py

Everything is rasterised at 2x and downsampled for smooth edges.
"""
import math
import os
import struct
import zlib

OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "safety-app", "assets")

INDIGO = (79, 70, 229, 255)
INDIGO_DEEP = (49, 46, 129, 255)
WHITE = (255, 255, 255, 255)


# ---------------------------------------------------------------------------
# Tiny raster helpers
# ---------------------------------------------------------------------------
def new_buffer(w, h):
    return bytearray(w * h * 4)


def fill_polygon(buf, w, h, pts, color):
    """Scanline fill of a polygon (points in pixel space)."""
    if len(pts) < 3:
        return
    ymin = max(0, int(math.floor(min(p[1] for p in pts))))
    ymax = min(h - 1, int(math.ceil(max(p[1] for p in pts))))
    rgba = bytes(color)
    if len(rgba) == 3:
        rgba = rgba + b"\xff"
    n = len(pts)
    for y in range(ymin, ymax + 1):
        yc = y + 0.5
        xs = []
        for i in range(n):
            x1, y1 = pts[i]
            x2, y2 = pts[(i + 1) % n]
            if (y1 <= yc < y2) or (y2 <= yc < y1):
                t = (yc - y1) / (y2 - y1)
                xs.append(x1 + t * (x2 - x1))
        xs.sort()
        for i in range(0, len(xs) - 1, 2):
            xa = max(0, int(math.ceil(xs[i] - 0.5)))
            xb = min(w - 1, int(math.floor(xs[i + 1] - 0.5)))
            if xb < xa:
                continue
            start = (y * w + xa) * 4
            end = (y * w + xb + 1) * 4
            buf[start:end] = rgba * (xb - xa + 1)


def fill_circle(buf, w, h, cx, cy, r, color, segments=48):
    pts = [
        (cx + r * math.cos(2 * math.pi * i / segments),
         cy + r * math.sin(2 * math.pi * i / segments))
        for i in range(segments)
    ]
    fill_polygon(buf, w, h, pts, color)


def stroke_segment(buf, w, h, p1, p2, width, color):
    """Round-capped thick line."""
    (x1, y1), (x2, y2) = p1, p2
    dx, dy = x2 - x1, y2 - y1
    length = math.hypot(dx, dy)
    if length == 0:
        return
    ux, uy = dx / length, dy / length
    nx, ny = -uy * width / 2, ux * width / 2
    fill_polygon(buf, w, h, [
        (x1 + nx, y1 + ny), (x2 + nx, y2 + ny), (x2 - nx, y2 - ny), (x1 - nx, y1 - ny)
    ], color)
    fill_circle(buf, w, h, x1, y1, width / 2, color)
    fill_circle(buf, w, h, x2, y2, width / 2, color)


def fill_rect(buf, w, h, x0, y0, x1, y1, color):
    fill_polygon(buf, w, h, [(x0, y0), (x1, y0), (x1, y1), (x0, y1)], color)


def downsample(buf, w, h):
    """2x box filter."""
    w2, h2 = w // 2, h // 2
    out = bytearray(w2 * h2 * 4)
    stride = w * 4
    for y in range(h2):
        r0 = buf[y * 2 * stride:(y * 2 + 1) * stride]
        r1 = buf[(y * 2 + 1) * stride:(y * 2 + 2) * stride]
        base = y * w2 * 4
        for x in range(w2):
            i = x * 8
            j = base + x * 4
            out[j] = (r0[i] + r0[i + 4] + r1[i] + r1[i + 4]) >> 2
            out[j + 1] = (r0[i + 1] + r0[i + 5] + r1[i + 1] + r1[i + 5]) >> 2
            out[j + 2] = (r0[i + 2] + r0[i + 6] + r1[i + 2] + r1[i + 6]) >> 2
            out[j + 3] = (r0[i + 3] + r0[i + 7] + r1[i + 3] + r1[i + 7]) >> 2
    return out, w2, h2


def write_png(path, w, h, buf):
    raw = bytearray()
    stride = w * 4
    for y in range(h):
        raw.append(0)  # filter: none
        raw += buf[y * stride:(y + 1) * stride]

    def chunk(tag, data):
        c = struct.pack(">I", len(data)) + tag + data
        return c + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    png = b"\x89PNG\r\n\x1a\n"
    png += chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0))
    png += chunk(b"IDAT", zlib.compress(bytes(raw), 9))
    png += chunk(b"IEND", b"")
    with open(path, "wb") as f:
        f.write(png)
    print(f"  wrote {os.path.basename(path)}  {w}x{h}")


# ---------------------------------------------------------------------------
# Brand shapes
# ---------------------------------------------------------------------------
def shield_points(cx, cy, size):
    """Unit shield outline scaled around (cx, cy)."""
    w = 0.30 * size
    top = cy - 0.34 * size
    shoulder = cy - 0.02 * size
    bottom = cy + 0.36 * size

    pts = [(cx - w, top), (cx + w, top), (cx + w, shoulder)]
    # right curve down to the bottom tip
    for i in range(1, 25):
        t = i / 24
        x = cx + w * (1 - t) ** 1.6
        y = shoulder + (bottom - shoulder) * math.sin(t * math.pi / 2)
        pts.append((x, y))
    # left curve back up
    for i in range(1, 25):
        t = 1 - i / 24
        x = cx - w * (1 - t) ** 1.6
        y = shoulder + (bottom - shoulder) * math.sin(t * math.pi / 2)
        pts.append((x, y))
    pts.append((cx - w, top))
    return pts


def check_points(cx, cy, size):
    """Check mark inside the shield, in unit coordinates around the centre."""
    return [
        (cx - 0.13 * size, cy + 0.01 * size),
        (cx - 0.03 * size, cy + 0.11 * size),
        (cx + 0.16 * size, cy - 0.11 * size),
    ]


def draw_shield(buf, w, h, cx, cy, size, shield_color, mark_color):
    fill_polygon(buf, w, h, shield_points(cx, cy, size), shield_color)
    p = check_points(cx, cy, size)
    stroke_segment(buf, w, h, p[0], p[1], size * 0.085, mark_color)
    stroke_segment(buf, w, h, p[1], p[2], size * 0.085, mark_color)


def vertical_gradient(buf, w, h, top_color, bottom_color):
    for y in range(h):
        t = y / max(1, h - 1)
        r = int(top_color[0] + (bottom_color[0] - top_color[0]) * t)
        g = int(top_color[1] + (bottom_color[1] - top_color[1]) * t)
        b = int(top_color[2] + (bottom_color[2] - top_color[2]) * t)
        row = bytes((r, g, b, 255)) * w
        buf[y * w * 4:(y + 1) * w * 4] = row


def render_icon(size):
    w = h = size * 2
    buf = new_buffer(w, h)
    vertical_gradient(buf, w, h, INDIGO, INDIGO_DEEP)
    draw_shield(buf, w, h, w / 2, h / 2, size * 1.02, WHITE, INDIGO)
    return downsample(buf, w, h)


def render_mark(size, color, transparent_bg=True):
    """Shield mark on a transparent background (splash / adaptive foreground)."""
    w = h = size * 2
    buf = new_buffer(w, h)
    if not transparent_bg:
        fill_rect(buf, w, h, 0, 0, w, h, color)
        draw_shield(buf, w, h, w / 2, h / 2, size * 0.95, WHITE, INDIGO)
    else:
        draw_shield(buf, w, h, w / 2, h / 2, size * 1.02, color, color)
    return downsample(buf, w, h)


def render_adaptive_foreground(size, color):
    """Adaptive icons are cropped, so the mark stays inside the 66% safe zone."""
    w = h = size * 2
    buf = new_buffer(w, h)
    draw_shield(buf, w, h, w / 2, h / 2, size * 0.85, color, color)
    return downsample(buf, w, h)


def main():
    os.makedirs(OUT, exist_ok=True)
    print("Generating Suraksha brand assets:")

    buf, w, h = render_icon(1024)
    write_png(os.path.join(OUT, "icon.png"), w, h, buf)

    buf, w, h = render_mark(512, WHITE)
    write_png(os.path.join(OUT, "splash-icon.png"), w, h, buf)

    buf, w, h = render_adaptive_foreground(1024, WHITE)
    write_png(os.path.join(OUT, "android-icon-foreground.png"), w, h, buf)

    buf, w, h = render_adaptive_foreground(1024, WHITE)
    write_png(os.path.join(OUT, "android-icon-monochrome.png"), w, h, buf)

    buf, w, h = render_icon(192)
    write_png(os.path.join(OUT, "favicon.png"), w, h, buf)

    print("Done.")


if __name__ == "__main__":
    main()

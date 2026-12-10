# A ground of old parchment for the page one signs in at: mottled, cracked and scratched, with
# nothing written on it. Made from random numbers alone (a fixed seed) with Pillow and ImageMagick:
# no photograph and no drawing of anyone's is in it.
#   python3 make.py   ->  parchment.webp
import random, subprocess, math
from PIL import Image, ImageDraw, ImageFilter, ImageChops
W, H = 1600, 1000
R = random.Random(8)
def run(*a): subprocess.run(["magick", *map(str, a)], check=True)
def soft(seed, blur, out):
    run("-size", f"{W}x{H}", "-seed", seed, "plasma:fractal", "-colorspace", "Gray", "-blur", f"0x{blur}", "-auto-level", out)
    return Image.open(out).convert("L")

# the mottling of the skin: broad, finer over it, and its grain
m1, m2, m3, m4 = soft(11, 90, "m1.png"), soft(12, 22, "m2.png"), soft(13, 5, "m3.png"), soft(16, 1.2, "m4.png")
# where the skin has dried most, which is where it has crazed
p1 = soft(14, 60, "p1.png")

# cracks: each sets out from somewhere, wanders, forks now and then and thins as it goes
def crack(d, x, y, a, life, width, tone, depth=0):
    pts = [(x, y)]
    way = a
    for i in range(int(life)):
        if R.random() < 0.06: way += R.gauss(0, 0.45)        # a kink, as a crack takes, after which it holds its new way
        a = way + R.gauss(0, 0.28)                           # and it is jagged all along
        step = R.uniform(3, 8)
        x += math.cos(a) * step; y += math.sin(a) * step
        pts.append((x, y))
        if depth < 3 and R.random() < 0.03:
            crack(d, x, y, way + R.choice([-1, 1]) * R.uniform(0.6, 1.35), life * R.uniform(0.2, 0.55), max(1, width - 1), min(225, tone + 35), depth + 1)
        if not (-40 < x < W + 40 and -40 < y < H + 40): break
    # drawn in runs, so that it thins and fades toward its end
    n = len(pts)
    for k in range(0, n - 1, 5):
        w = width if k < n * 0.5 else max(1, width - 1)
        d.line(pts[k:k + 6], fill=min(238, tone + int(70 * k / n)), width=w)

big = Image.new("L", (W, H), 255); d = ImageDraw.Draw(big)
for i in range(9):
    side = R.random()
    x, y = (R.uniform(0, W), R.choice([0, H])) if side < 0.5 else (R.choice([0, W]), R.uniform(0, H))
    a = math.atan2(H / 2 + R.uniform(-300, 300) - y, W / 2 + R.uniform(-500, 500) - x)
    crack(d, x, y, a, R.uniform(140, 360), 3, R.randint(50, 100))
big = big.filter(ImageFilter.GaussianBlur(0.8))

fine = Image.new("L", (W, H), 255); d = ImageDraw.Draw(fine)
for i in range(170):
    crack(d, R.uniform(0, W), R.uniform(0, H), R.uniform(0, 2 * math.pi), R.uniform(8, 45), 1, R.randint(120, 200), 2)
fine = fine.filter(ImageFilter.GaussianBlur(0.5))

# scratches: short and nearly straight, mostly one way, a few across
s = Image.new("L", (W, H), 255); d = ImageDraw.Draw(s)
for i in range(420):
    x, y = R.uniform(0, W), R.uniform(0, H)
    a = R.gauss(-0.35, 0.25) if R.random() < 0.75 else R.uniform(0, math.pi)
    n = R.choice([14, 24, 40, 70, 120, 220]) * R.uniform(0.5, 1.3)
    bend = R.gauss(0, 0.0012)
    pts = [(x + math.cos(a + bend * t) * t, y + math.sin(a + bend * t) * t) for t in range(0, int(n), 4)]
    if len(pts) > 1: d.line(pts, fill=R.randint(150, 228), width=1)
s = s.filter(ImageFilter.GaussianBlur(0.5))

# stains: a few rings where something stood, and blots
st = Image.new("L", (W, H), 255); d = ImageDraw.Draw(st)
for i in range(7):
    x, y, r = R.uniform(0, W), R.uniform(0, H), R.uniform(70, 260)
    q = R.uniform(0.6, 1)
    d.ellipse((x - r, y - r * q, x + r, y + r * q), outline=R.randint(185, 215), width=R.randint(3, 8))
for i in range(60):
    x, y, r = R.uniform(0, W), R.uniform(0, H), R.uniform(2, 16)
    d.ellipse((x - r, y - r, x + r, y + r), fill=R.randint(190, 232))
st = st.filter(ImageFilter.GaussianBlur(9))

px = [im.load() for im in (m1, m2, m3, m4, p1, big, fine, s, st)]
out = Image.new("L", (W, H)); o = out.load()
for y in range(H):
    for x in range(W):
        a, b, c, g, q, k1, k2, sc, sn = (p[x, y] / 255 for p in px)
        v = 0.58 + 0.26 * a + 0.15 * b + 0.07 * c + 0.06 * (g - 0.5)          # the skin and its grain
        # it is darker toward its edges, as a leaf long handled is
        ex, ey = abs(x / W - 0.5) * 2, abs(y / H - 0.5) * 2
        v *= 1 - 0.16 * (ex ** 3 + ey ** 3) / 2
        v *= 1 - 0.70 * (1 - k1)                                              # the cracks
        v *= 1 - 0.55 * (1 - k2) * min(1, max(0.15, (q - 0.35) * 3.0))        # crazing, where it has dried most
        v *= 1 - 0.45 * (1 - sc)                                              # scratches
        v *= 1 - 0.50 * (1 - sn)                                              # stains
        o[x, y] = max(0, min(255, int(v * 255)))
# the cracks have a lighter lip on one side, where the skin has lifted
lip = ImageChops.offset(big, 2, 2)
out = ImageChops.add(out, ImageChops.invert(lip).point(lambda t: t // 9))
out.save("gray.png")
run("gray.png", "+level-colors", "#3a2412,#f3e3c2", "-quality", "80", "parchment.webp")
run("parchment.webp", "-resize", "1000x", "preview.png")

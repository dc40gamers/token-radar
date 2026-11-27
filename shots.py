"""shots.py — render 3 screenshot dashboard dari /tmp/trout3 ke starter/screenshots/.

Papan, satu panel detail, dan satu tampilan tersaring. Ukuran dijaga di dalam batas gate:
sisi panjang <= 1440, sisi pendek >= 800, tiap file 300-350 KB.
"""
import sys, pathlib
from playwright.sync_api import sync_playwright

OUT = pathlib.Path("/tmp/trout3")
DST = pathlib.Path("/home/ubuntu/makefun/token-radar-01-kit/starter/screenshots")
DST.mkdir(parents=True, exist_ok=True)
for old in DST.glob("*.png"):
    old.unlink()

W, H = 1440, 900
url = OUT.joinpath("dashboard/index.html").resolve().as_uri()

with sync_playwright() as p:
    b = p.chromium.launch(args=["--no-sandbox", "--hide-scrollbars"])
    pg = b.new_page(viewport={"width": W, "height": H}, device_scale_factor=2)
    pg.goto(url)
    pg.wait_for_selector("tbody tr")

    # 1. papan
    pg.screenshot(path=str(DST / "1-board.png"))
    print("board ok")

    # 2. panel detail protokol teratas
    pg.evaluate("document.querySelector('tbody tr').click()")
    pg.wait_for_selector("#drawer:not([hidden]) .calc")
    pg.screenshot(path=str(DST / "2-detail.png"))
    print("detail ok")
    pg.evaluate("document.getElementById('drawer').hidden=true;document.getElementById('scrim').hidden=true")

    # 3. tampilan tersaring: hanya kategori DeFi, cari "DEX"
    pg.select_option("#cat", "Risk Curators")
    pg.wait_for_timeout(300)
    pg.wait_for_timeout(350)
    pg.screenshot(path=str(DST / "3-filtered.png"))
    print("filtered ok")
    b.close()

# Normalisasi: sisi panjang maksimal 1440, tiap file 300-350 KB.
from PIL import Image
for f in sorted(DST.glob("*.png")):
    im = Image.open(f).convert("RGB")
    if max(im.size) > 1440:
        r = 1440 / max(im.size)
        im = im.resize((round(im.width * r), round(im.height * r)), Image.LANCZOS)
    if min(im.size) < 800:
        r = 800 / min(im.size)
        im = im.resize((round(im.width * r), round(im.height * r)), Image.LANCZOS)
    q = 78
    while True:
        im.save(f, "PNG", optimize=True)
        n = f.stat().st_size
        if n <= 350_000 or q <= 0:
            break
        if n > 350_000:
            im = Image.open(f).convert("P", palette=Image.ADAPTIVE, colors=max(32, 256 - (350_000 // max(n, 1)) * 64))
    print(f.name, Image.open(f).size, round(f.stat().st_size / 1024), "KB")

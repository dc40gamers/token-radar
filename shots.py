"""shots.py — render tiga screenshot dashboard: papan, panel detail, tampilan tersaring.

Sumber: /tmp/tr2/out (hasil jalan main.ts). Ukuran dijaga di dalam batas gate:
sisi panjang <= 1440, sisi pendek >= 800, tiap file 300-350 KB.
"""
import pathlib
from playwright.sync_api import sync_playwright
from PIL import Image

SRC = pathlib.Path("/tmp/tr2/out")
DST = pathlib.Path("/tmp/tr2/screenshots")
DST.mkdir(parents=True, exist_ok=True)
for old in DST.glob("*.png"):
    old.unlink()

W, H = 1440, 900
url = (SRC / "dashboard/index.html").resolve().as_uri()

with sync_playwright() as p:
    b = p.chromium.launch(args=["--no-sandbox", "--hide-scrollbars"])
    pg = b.new_page(viewport={"width": W, "height": H}, device_scale_factor=2)
    pg.goto(url)
    pg.wait_for_selector("tbody tr")

    pg.screenshot(path=str(DST / "1-board.png"))
    print("board ok")

    pg.evaluate("document.querySelector('tbody tr').click()")
    pg.wait_for_selector("#drawer:not([hidden]) .calc")
    pg.wait_for_timeout(250)
    pg.screenshot(path=str(DST / "2-detail.png"))
    print("detail ok")
    pg.evaluate("document.getElementById('drawer').hidden=true;document.getElementById('scrim').hidden=true")

    pg.select_option("#cat", "Risk Curators")
    pg.wait_for_timeout(200)
    pg.fill("#q", "gauntlet")
    pg.wait_for_timeout(300)
    pg.screenshot(path=str(DST / "3-filtered.png"))
    print("filtered ok")
    b.close()

for f in sorted(DST.glob("*.png")):
    im = Image.open(f).convert("RGB")
    if max(im.size) > 1440:
        r = 1440 / max(im.size)
        im = im.resize((round(im.width * r), round(im.height * r)), Image.LANCZOS)
    if min(im.size) < 800:
        r = 800 / min(im.size)
        im = im.resize((round(im.width * r), round(im.height * r)), Image.LANCZOS)
    im.save(f, "PNG", optimize=True)
    n = f.stat().st_size
    if n > 350_000:
        colors = 200
        while n > 350_000 and colors >= 48:
            Image.open(f).convert("RGB").convert("P", palette=Image.ADAPTIVE, colors=colors).save(f, "PNG", optimize=True)
            colors -= 32
            n = f.stat().st_size
    print(f.name, Image.open(f).size, round(f.stat().st_size / 1024), "KB")

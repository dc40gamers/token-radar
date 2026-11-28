"""shots.py — ambil tiga screenshot dashboard dari folder keluaran.

Papan, satu panel detail, dan satu tampilan tersaring. Ukuran dijaga di dalam batas
gate: sisi panjang maksimal 1440, sisi pendek minimal 800, tiap berkas 300-350 KB.
Argumen pertama folder keluaran, argumen kedua folder tujuan (bawaan: screenshots
di dalam folder keluaran).
"""
import pathlib
import sys

from PIL import Image
from playwright.sync_api import sync_playwright

SRC = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else "/tmp/ro").resolve()
DST = pathlib.Path(sys.argv[2] if len(sys.argv) > 2 else SRC / "screenshots").resolve()
DST.mkdir(parents=True, exist_ok=True)
for old in DST.glob("*.png"):
    old.unlink()

W, H = 1440, 900
URL = (SRC / "dashboard" / "index.html").as_uri()

with sync_playwright() as p:
    browser = p.chromium.launch(args=["--no-sandbox", "--hide-scrollbars"])
    page = browser.new_page(viewport={"width": W, "height": H}, device_scale_factor=2)
    page.goto(URL)
    page.wait_for_selector("tbody tr")

    page.screenshot(path=str(DST / "1-board.png"))
    print("papan ok")

    page.evaluate("document.querySelector('tbody tr').click()")
    page.wait_for_selector("#drawer:not([hidden]) .calc")
    page.wait_for_timeout(250)
    page.screenshot(path=str(DST / "2-detail.png"))
    print("detail ok")
    page.evaluate("document.getElementById('drawer').hidden=true;document.getElementById('scrim').hidden=true")

    page.select_option("#cat", "Risk Curators")
    page.wait_for_timeout(200)
    page.fill("#q", "gauntlet")
    page.wait_for_timeout(300)
    page.screenshot(path=str(DST / "3-filtered.png"))
    print("tersaring ok")
    browser.close()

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
    colors = 200
    while n > 350_000 and colors >= 48:
        Image.open(f).convert("RGB").convert("P", palette=Image.ADAPTIVE, colors=colors).save(f, "PNG", optimize=True)
        colors -= 32
        n = f.stat().st_size
    print(f.name, Image.open(f).size, round(f.stat().st_size / 1024), "KB")

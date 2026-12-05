# ファビコン・アプリアイコンを作る（ホーム画面のロゴ＝app/main.js の App.emblem と同じ図形）
# 使い方: python 取り込み/アイコン作成.py
#   icons/favicon.svg（背景なし）と、背景付きの PNG 3種（Chrome / Edge のヘッドレス機能で描画）を作り直す。
#   ロゴの形を変えたら、ここの WING / BONES などを app/main.js と同じに直してから実行する。
import os
import pathlib
import subprocess
import tempfile

ROOT = pathlib.Path(__file__).resolve().parent.parent
ICONS = ROOT / "icons"
BG = "#10141b"  # app/style.css の --bg

WING = "M104 60 C122 40 150 25 194 12 L181 32 L190 34 L170 48 L179 52 L157 63 L164 69 L140 73 C127 74 115 70 104 66 Z"
BONES = "M108 61 Q150 36 192 14 M134 50 L176 51 M126 58 L154 64"

BODY = (
    '<defs><linearGradient id="emR" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#e9c983"/><stop offset="1" stop-color="#8f3a24"/></linearGradient>'
    '<linearGradient id="emL" x1="1" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e9c983"/><stop offset="1" stop-color="#4f6a33"/></linearGradient>'
    '<linearGradient id="emC" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f1d79c"/><stop offset="1" stop-color="#a9843f"/></linearGradient></defs>'
    '<g stroke="#e3c47f" stroke-width="{sw}" stroke-linejoin="round">'
    f'<path d="{WING}" fill="url(#emR)"/>'
    f'<path d="{WING}" fill="url(#emL)" transform="translate(200 0) scale(-1 1)"/>'
    '{bones}'
    '<path d="M100 22 L95 34 L86 28 L90 42 L100 50 L110 42 L114 28 L105 34 Z" fill="url(#emC)"/>'
    '<path d="M100 46 L115 62 L100 100 L85 62 Z" fill="#141921" stroke-width="{sw2}"/>'
    '<path d="M100 56 L108 64 L100 86 L92 64 Z" fill="url(#emC)" stroke="none"/>'
    '</g>'
)
BONES_SVG = (
    f'<path d="{BONES}" fill="none" stroke-width="1.1" opacity=".75"/>'
    f'<path d="{BONES}" fill="none" stroke-width="1.1" opacity=".75" transform="translate(200 0) scale(-1 1)"/>'
)


def svg(size_box, with_bg, small):
    """size_box: 正方形の一辺（図形の中心 100,56 を真ん中に置く）"""
    x0, y0 = 100 - size_box / 2, 56 - size_box / 2
    # タブの小さい表示では細い線がつぶれるので、線を太めにし翼の骨は省く
    body = BODY.format(sw=4 if small else 1.6, sw2=4 if small else 2, bones="" if small else BONES_SVG)
    bg = f'<rect x="{x0}" y="{y0}" width="{size_box}" height="{size_box}" fill="{BG}"/>' if with_bg else ""
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{x0} {y0} {size_box} {size_box}">{bg}{body}</svg>'


def find_browser():
    for p in [
        r"C:\Program Files\Google\Chrome\Application\chrome.exe",
        r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
        r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
        r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
    ]:
        if os.path.exists(p):
            return p
    raise SystemExit("Chrome / Edge が見つかりません")


def render_png(svg_text, px, out):
    browser = find_browser()
    with tempfile.TemporaryDirectory() as tmp:
        html = pathlib.Path(tmp) / "icon.html"
        html.write_text(
            f'<!DOCTYPE html><html><body style="margin:0;background:{BG}">'
            f'<div style="width:{px}px;height:{px}px">{svg_text.replace("<svg ", f"<svg width=\"{px}\" height=\"{px}\" ", 1)}</div></body></html>',
            encoding="utf-8",
        )
        subprocess.run(
            [browser, "--headless=new", "--disable-gpu", "--hide-scrollbars", "--force-device-scale-factor=1",
             f"--user-data-dir={tmp}\\profile", f"--window-size={px},{px}",
             f"--screenshot={out}", html.as_uri()],
            check=True, capture_output=True, timeout=60,
        )
    print("作成:", out.relative_to(ROOT))


def main():
    # タブ用 SVG（背景なし・余白少なめで大きく見せる）
    (ICONS / "favicon.svg").write_text(svg(204, False, True), encoding="utf-8")
    print("作成: icons/favicon.svg")
    # アプリ用 PNG（背景付き。512 は maskable 兼用なので、丸く切り抜かれても翼の先が残る余白を取る）
    render_png(svg(240, True, True), 192, ICONS / "icon-192.png")
    render_png(svg(280, True, False), 512, ICONS / "icon-512.png")
    render_png(svg(250, True, False), 180, ICONS / "apple-touch-icon.png")


if __name__ == "__main__":
    main()

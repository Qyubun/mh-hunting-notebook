"""図鑑のモンスターアイコンを作る。
元: モンスターハンター\\アイコン\\（アイコン一覧.csv と、タブごとのフォルダの PNG）。元のファイルは変えない。
先: ツール\\icons\\monsters\\<区分の頭文字><No>.webp（長い辺を最大 320px に縮小した WebP。小さい元画像は拡大しない）
    ツール\\取り込み\\モンスターアイコン.json（モンスター → ファイル・アイコンの作品・種類・出典）。取り込み.py がこれを図鑑に入れる。

使い方（アイコンを足したり差し替えたりしたとき）:
  python -X utf8 モンスターアイコン_変換.py   → そのあと 取り込み.bat
"""
import csv
import json
import os

from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
TOOL = os.path.dirname(HERE)
SRC = os.path.normpath(os.path.join(TOOL, "..", "アイコン"))
OUT_DIR = os.path.join(TOOL, "icons", "monsters")
OUT_JSON = os.path.join(HERE, "モンスターアイコン.json")
MAX = 320
# CSV の「タブ」→ 図鑑の区分とファイル名の頭文字
TABS = {"大型モンスター一覧": ("大型", "L"), "小型モンスター": ("小型", "S"), "派生作品のモンスター": ("派生作品", "D"), "コラボモンスター": ("コラボ", "C")}


def main():
    lines = open(os.path.join(SRC, "アイコン一覧.csv"), encoding="utf-8-sig").read().splitlines()
    head = [l for l in lines if l.startswith("#")]
    rows = list(csv.DictReader([l for l in lines if not l.startswith("#")]))
    os.makedirs(OUT_DIR, exist_ok=True)
    out = {}
    made = 0
    for r in rows:
        cat, pre = TABS[r["タブ"]]
        key = cat + ":" + r["モンスター"]
        path = os.path.join(SRC, r["保存先"]) if r["保存先"] else ""
        if not path or not os.path.exists(path):
            out[key] = {"file": "", "メモ": "アイコンのファイルなし"}
            continue
        name = f"{pre}{int(r['No']):03d}.webp"
        im = Image.open(path)
        im = im.convert("RGBA")
        im.thumbnail((MAX, MAX), Image.LANCZOS)
        im.save(os.path.join(OUT_DIR, name), "WEBP", quality=82, method=6)
        made += 1
        out[key] = {"file": "icons/monsters/" + name, "種類": r["種類"], "作品": r["アイコンの作品"],
                    "出典": r["ファイルページ"] or r["画像URL"], "元ファイル": "アイコン\\" + r["保存先"]}
    data = {"説明": "図鑑のアイコン。モンスターアイコン_変換.py が モンスターハンター\\アイコン\\ から作る。キーは「区分:モンスター名」",
            "元の一覧": " / ".join(h.lstrip("# ") for h in head), "アイコン": out}
    json.dump(data, open(OUT_JSON, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    size = sum(os.path.getsize(os.path.join(OUT_DIR, f)) for f in os.listdir(OUT_DIR))
    print(f"完了。アイコン {made} / 一覧 {len(rows)}（合計 {size // 1024} KB）")


if __name__ == "__main__":
    main()

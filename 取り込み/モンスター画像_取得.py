"""図鑑に出すモンスター画像の「場所（URL）」を集める。画像そのものは保存しない（表示のたびに出典サイトから読む）。

出典: Monster Hunter Wiki（monsterhunterwiki.org、非公式のファンWiki）の各モンスターのページで、最初に出る大きい画像（情報欄の画像）。
英名（モンスター.xlsx の「英名」= data/common.json の en）でページを引く。見つからないモンスターは画像なし。

使い方（取り込み.bat の後で、モンスターが増えたときだけ）:
  python -X utf8 モンスター画像_取得.py          # まだ無いものだけ取りに行く
  python -X utf8 モンスター画像_取得.py --全部    # 全部取り直す
結果は 取り込み\\モンスター画像.json。取り込み.py がこれを読んで図鑑に入れる。1秒に1件ずつ取りに行く。
"""
import datetime
import json
import os
import re
import sys
import time
import urllib.parse
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "モンスター画像.json")
SRC = os.path.join(HERE, "..", "data", "common.json")
API = "https://monsterhunterwiki.org/api.php"
UA = "hunting-notebook/1.0 (personal monster list; image URL lookup)"
SIZE = 160


def get(params):
    url = API + "?" + urllib.parse.urlencode(params)
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.load(r)


def pick(html):
    for m in re.finditer(r'<img[^>]+src="([^"]+)"[^>]*width="(\d+)"', html):
        src, w = m.group(1), int(m.group(2))
        name = src.rsplit("/", 1)[-1]
        if w < 80 or re.search(r"Ornament|UI-|Icon_|Logo|Banner", name):
            continue
        # サムネイルの大きさをそろえる（/thumb/…/284px-xxx → 160px）
        src = re.sub(r"/(\d+)px-", lambda x: f"/{min(SIZE, int(x.group(1)))}px-", src)
        return src
    return ""


def main():
    full = "--全部" in sys.argv
    mons = json.load(open(SRC, encoding="utf-8"))["monsters"]
    data = json.load(open(OUT, encoding="utf-8")) if os.path.exists(OUT) else {"説明": "", "画像": {}}
    data["説明"] = "図鑑の画像の場所。出典 Monster Hunter Wiki（monsterhunterwiki.org・非公式）の各ページの画像。モンスター画像_取得.py が作る。画像は保存せず URL だけ持つ"
    imgs = data["画像"]
    todo = [m for m in mons if m.get("en") and (full or m["n"] not in imgs)]
    print(f"対象 {len(todo)}件")
    today = datetime.date.today().isoformat()
    for i, m in enumerate(todo, 1):
        en = m["en"].split("/")[0].strip()
        try:
            d = get({"action": "parse", "page": en, "prop": "text", "redirects": 1, "format": "json"})
            if "error" in d:
                imgs[m["n"]] = {"img": "", "page": "", "取得日": today, "メモ": "ページなし"}
            else:
                title = d["parse"]["title"]
                # 別の名前のページに転送された（例 Catfish → Gajau）ときは、違うモンスターの画像になるので使わない
                if title.lower() != en.lower():
                    imgs[m["n"]] = {"img": "", "page": "https://monsterhunterwiki.org/wiki/" + urllib.parse.quote(title.replace(" ", "_")),
                                    "取得日": today, "メモ": f"Wiki で別ページ（{title}）に転送されたため使わない"}
                else:
                    imgs[m["n"]] = {"img": pick(d["parse"]["text"]["*"]),
                                    "page": "https://monsterhunterwiki.org/wiki/" + urllib.parse.quote(title.replace(" ", "_")),
                                    "取得日": today}
        except Exception as e:  # 通信エラーは次回に回す
            print("  失敗:", m["n"], e)
        if i % 20 == 0:
            json.dump(data, open(OUT, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
            print(f"  {i}/{len(todo)}")
        time.sleep(1)
    json.dump(data, open(OUT, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    ok = sum(1 for v in imgs.values() if v.get("img"))
    print(f"完了。画像あり {ok} / 記録 {len(imgs)} / モンスター {len(mons)}")


if __name__ == "__main__":
    main()

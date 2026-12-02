"""新作情報（自動収集分）を data/news-auto.js に追加する。

クラウドの定期実行（毎日 0時・12時 日本時間）が、調べた結果をこのスクリプトに渡す。
手で使ってもよい。Excel（シリーズ情報.xlsx）は読みも書きもしない。

使い方:
  python -X utf8 新作情報_追加.py 候補.json      # 候補を追加（重複・不正な行は入れない）
  python -X utf8 新作情報_追加.py --checked      # 何も見つからなかったとき、最終確認日時だけ更新
  python -X utf8 新作情報_追加.py --list         # 今入っている件数と最新5件を表示

候補.json の形（配列）:
  [{"d": "2026-12-10", "title": "モンスターハンターワイルズ：アセンダンス",
    "kind": "発表", "t": "内容（日本語・1〜2文）",
    "src": "https://...", "srcName": "公式サイト", "conf": "公式"}]
  d     : 出来事の日付 YYYY-MM-DD（分からなければ YYYY-MM か YYYY）。推測で埋めない
  kind  : 発表 / 発売日発表 / 発売 / PV / 体験版・ベータ / アップデート / イベント / コラボ / 配信番組 / その他
  conf  : 公式（公式サイト・公式X・公式配信）/ 報道（ゲームメディア）/ 未確認（噂・リーク）
"""
import datetime
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "..", "data", "news-auto.js")
JST = datetime.timezone(datetime.timedelta(hours=9))
KINDS = ["発表", "発売日発表", "発売", "PV", "体験版・ベータ", "アップデート", "イベント", "コラボ", "配信番組", "その他"]
CONFS = ["公式", "報道", "未確認"]
HEAD = "/* 新作情報（自動収集分）。取り込み\\新作情報_追加.py が書く。手で直すときは JSON の形を崩さない */\n"


def now():
    return datetime.datetime.now(JST).strftime("%Y-%m-%d %H:%M")


def load():
    if not os.path.exists(OUT):
        return {"checked": "", "items": []}
    s = open(OUT, encoding="utf-8").read()
    i = s.index("window.MHDATA.newsAuto =") + len("window.MHDATA.newsAuto =")
    return json.loads(s[i:].strip().rstrip(";"))


def save(data):
    data["items"].sort(key=lambda x: (x["d"], x["found"]), reverse=True)
    body = json.dumps(data, ensure_ascii=False, indent=1)
    with open(OUT, "w", encoding="utf-8", newline="\n") as f:
        f.write(HEAD + "window.MHDATA = window.MHDATA || {};\nwindow.MHDATA.newsAuto = " + body + ";\n")


def norm(s):
    return re.sub(r"[\s・、。「」『』（）()【】:：!！?？~〜\-ー]", "", s or "").lower()


def check(x):
    """不正なら理由を返す"""
    for k in ["d", "title", "kind", "t", "src", "conf"]:
        if not str(x.get(k, "")).strip():
            return f"{k} が空"
    if not re.fullmatch(r"\d{4}(-\d{2}(-\d{2})?)?", x["d"]):
        return "d の形が違う（YYYY-MM-DD / YYYY-MM / YYYY）"
    if not re.match(r"https?://", x["src"]):
        return "src が URL ではない"
    if x["kind"] not in KINDS:
        return "kind が一覧に無い: " + x["kind"]
    if x["conf"] not in CONFS:
        return "conf が一覧に無い: " + x["conf"]
    if x["d"][:10] > (datetime.datetime.now(JST) + datetime.timedelta(days=800)).strftime("%Y-%m-%d"):
        return "日付が先すぎる"
    return ""


def main():
    data = load()
    args = sys.argv[1:]
    if not args or args[0] == "--list":
        print(f"{len(data['items'])}件 / 最終確認 {data.get('checked') or '-'}")
        for x in data["items"][:5]:
            print(" ", x["d"], x["title"], x["t"][:40])
        return
    if args[0] == "--checked":
        data["checked"] = now()
        save(data)
        print("最終確認日時を更新:", data["checked"])
        return

    cands = json.load(open(args[0], encoding="utf-8"))
    seen_src = {x["src"] for x in data["items"]}
    seen_txt = {(x["d"], norm(x["t"])) for x in data["items"]}
    added = 0
    for x in cands:
        x = {k: str(v).strip() for k, v in x.items() if k in ["d", "title", "kind", "t", "src", "srcName", "conf"]}
        why = check(x)
        if why:
            print("× 入れない:", why, "|", x.get("t", "")[:40])
            continue
        if x["src"] in seen_src or (x["d"], norm(x["t"])) in seen_txt:
            print("- 重複:", x["d"], x["t"][:40])
            continue
        x["found"] = now()
        data["items"].append(x)
        seen_src.add(x["src"])
        seen_txt.add((x["d"], norm(x["t"])))
        added += 1
        print("○ 追加:", x["d"], x["title"], x["t"][:40])
    data["checked"] = now()
    save(data)
    print(f"追加 {added}件 / 合計 {len(data['items'])}件 / 最終確認 {data['checked']}")


if __name__ == "__main__":
    main()

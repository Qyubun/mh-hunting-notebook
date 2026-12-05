r"""Excel（元データ）を読み込んで、ツール用のデータ（ツール\data\*.js と *.json）を作る。

- Excel は読むだけで書き換えない。
- 何度実行してもよい。ブラウザに保存したお気に入り・メモ・装備構成・所持品は消えない（別保存のため）。
- 対象のシリーズと Excel の場所は「シリーズ設定.json」に書く。

使い方: 取り込み.bat をダブルクリック（または python -X utf8 取り込み.py）
出力:
  data/series-list.js   シリーズの一覧（画面上部の切替に出る）
  data/common.js/.json  モンスター図鑑・作品情報（全シリーズ共通）
  data/<id>.js/.json    シリーズごとの装備・スキル・ルール（装備Excelがあるシリーズのみ）
"""
import os, re, sys, json, datetime, unicodedata, collections
import openpyxl

HERE = os.path.dirname(os.path.abspath(__file__))
TOOL = os.path.dirname(HERE)
OUT = os.path.join(TOOL, "data")
NOW = datetime.datetime.now().strftime("%Y-%m-%d %H:%M")
WARN = []


# 状態異常の英語名 → 日本語名（取り込み\状態異常の名前.json。Excel は書き換えない）
try:
    STATUS_JA = [(x["英語"], x["日本語"]) for x in json.load(open(os.path.join(HERE, "状態異常の名前.json"), encoding="utf-8"))["置き換え"]]
except FileNotFoundError:
    STATUS_JA = []


def status_ja(s):
    for en, ja in STATUS_JA:
        s = s.replace(en + "（英語表記のまま）", ja).replace(en, ja)
    if re.search(r"[A-Za-z]{4,}", re.sub(r"（[^）]*）|\([^)]*\)", "", s).replace("DOWN", "")):
        warn("状態異常に英語のままの名前があります（状態異常の名前.json に足すと日本語になります）: " + s)
    return s


def warn(msg):
    WARN.append(msg)
    print("  [注意]", msg)


def nf(s):
    if s is None:
        return ""
    if isinstance(s, datetime.datetime):
        return s.strftime("%Y-%m-%d")
    return unicodedata.normalize("NFKC", str(s)).strip()


def tx(s):
    """名前・説明はそのまま（ⅢをIIIにしない）。日付だけ整形"""
    if s is None:
        return ""
    if isinstance(s, datetime.datetime):
        return s.strftime("%Y-%m-%d")
    return str(s).strip()


def num(v):
    if v in (None, ""):
        return None
    if isinstance(v, (int, float)):
        return v
    m = re.search(r"-?\d+(\.\d+)?", str(v))
    return float(m.group()) if m and "." in m.group() else (int(m.group()) if m else None)


def load(path):
    if not os.path.exists(path):
        return None
    return openpyxl.load_workbook(path, read_only=True, data_only=True)


class Row(dict):
    """見出しは NFKC で正規化して持つので、引くときも正規化する（全角括弧などの違いを吸収）"""
    def get(self, k, d=None):
        return dict.get(self, nf(k), d)


def table(wb, sheet, header_hint):
    """見出し行を header_hint（列名）で探して、辞書のリストにする。見出しが重複した列は「名前#2」とする"""
    if sheet not in wb.sheetnames:
        return []
    it = list(wb[sheet].iter_rows(values_only=True))
    hi = next((i for i, r in enumerate(it[:10]) if header_hint in [nf(c) for c in r]), None)
    if hi is None:
        warn(f"{sheet}: 見出し「{header_hint}」が見つからない")
        return []
    head, seen = [], collections.Counter()
    for c in it[hi]:
        h = nf(c); seen[h] += 1
        head.append(h if seen[h] == 1 else f"{h}#{seen[h]}")
    out = []
    for r in it[hi + 1:]:
        if not any(c not in (None, "") for c in r):
            continue
        out.append(Row({head[i]: r[i] for i in range(min(len(head), len(r))) if head[i]}))
    return out


def write(name, obj, var):
    os.makedirs(OUT, exist_ok=True)
    js = json.dumps(obj, ensure_ascii=False, separators=(",", ":"))
    with open(os.path.join(OUT, name + ".json"), "w", encoding="utf-8") as f:
        f.write(json.dumps(obj, ensure_ascii=False, indent=1))
    with open(os.path.join(OUT, name + ".js"), "w", encoding="utf-8") as f:
        f.write("window.MHDATA=window.MHDATA||{};" + var + "=" + js + ";\n")


# ------------------------------------------------------------ 共通（図鑑・作品情報）
ELEMENTS = ["火", "水", "雷", "氷", "龍", "毒", "麻痺", "睡眠", "爆破"]


def els_in(v):
    """「龍（MH4Gまで）・火」のような文字から、含まれる属性名だけを取り出す（条件つきの記載は詳細画面で原文を表示）"""
    t = tx(v)
    return [e for e in ELEMENTS if e in t]


def build_common(cfg):
    base = HERE
    res = {"generated": NOW, "monsters": [], "overview": [], "titles": [], "summary": [], "timeline": [], "sources": [], "seriesTimeline": {}}
    mp = os.path.normpath(os.path.join(base, cfg["共通"]["モンスター"]))
    wb = load(mp)
    if not wb:
        warn("モンスターのExcelが見つからない: " + mp)
    else:
        res["monsterSource"] = os.path.basename(mp)
        app_cols = []
        for r in table(wb, "大型モンスター一覧", "モンスター"):
            if not app_cols:
                keys = list(r.keys())
                i0 = keys.index("初登場作品") + 1 if "初登場作品" in keys else 0
                app_cols = [k for k in keys[i0:] if re.match(r"^MH", k)]
                res["appearCols"] = app_cols
            name = tx(r.get("モンスター"))
            if not name:
                continue
            res["monsters"].append({
                "n": name, "cat": "大型", "no": r.get("No."), "sp": tx(r.get("種族")), "al": tx(r.get("別名")), "en": tx(r.get("英名")),
                "type": tx(r.get("種類")), "first": tx(r.get("初登場作品")),
                "ap": [c for c in app_cols if num(r.get(c)) == 1],
                "weak": els_in(r.get("弱点属性")),
                "weakDetail": tx(r.get("属性肉質（数値が大きいほど効く）")), "weakRef": tx(r.get("弱点の参照作品")),
                "weakSrc": tx(r.get("弱点の出典")), "weakNote": tx(r.get("弱点の備考")),
                "atk": els_in(r.get("攻撃属性")),
                "atkRaw": tx(r.get("攻撃属性")), "status": status_ja(tx(r.get("状態異常"))), "atkSrc": tx(r.get("攻撃属性の出典")),
            })
        for sheet, cat in (("小型モンスター", "小型"), ("派生作品のモンスター", "派生作品"), ("コラボモンスター", "コラボ")):
            for r in table(wb, sheet, "モンスター"):
                name = tx(r.get("モンスター"))
                if name:
                    res["monsters"].append({"n": name, "cat": cat, "no": r.get("No."), "sp": tx(r.get("種族")), "al": tx(r.get("別名")),
                                            "en": tx(r.get("英名")), "first": tx(r.get("初登場作品")), "ap": [], "weak": [], "atk": [],
                                            "note": tx(r.get("備考") or r.get("区分") or r.get("コラボ先"))})
        # 図鑑のアイコン（モンスターアイコン_変換.py が モンスターハンター\アイコン\ から作ったもの）
        ip = os.path.join(HERE, "モンスターアイコン.json")
        if os.path.exists(ip):
            icons = json.load(open(ip, encoding="utf-8")).get("アイコン", {})
            n_icon = 0
            for m in res["monsters"]:
                v = icons.get(m["cat"] + ":" + m["n"]) or {}
                if v.get("file") and os.path.exists(os.path.join(TOOL, v["file"])):
                    m["img"] = v["file"]
                    m["imgSrc"] = v.get("出典", "")
                    m["imgKind"] = v.get("種類", "")
                    m["imgFrom"] = v.get("作品", "")
                    n_icon += 1
            res["imageSource"] = "Monster Hunter Wiki（monsterhunterwiki.org ほか・非公式のファンWiki）。モンスターハンター\アイコン\アイコン一覧.csv"
            print(f"  アイコン: {n_icon}体")
        else:
            warn("モンスターアイコン.json が無い（モンスターアイコン_変換.py を先に実行）")
        for r in table(wb, "モンスター概要", "区分"):
            res["overview"].append({k: tx(v) for k, v in r.items()})
        for s in cfg["シリーズ"]:
            sh = s.get("年表シート")
            if sh:
                res["seriesTimeline"][s["id"]] = [{k: tx(v) for k, v in r.items()} for r in table(wb, sh, "日付")]
    tp = os.path.normpath(os.path.join(base, cfg["共通"]["作品情報"]))
    wb = load(tp)
    if not wb:
        warn("作品情報のExcelが見つからない: " + tp)
    else:
        res["titleSource"] = os.path.basename(tp)
        res["titles"] = [{k: tx(v) for k, v in r.items()} for r in table(wb, "タイトル一覧", "タイトル")]
        res["summary"] = [{k: tx(v) for k, v in r.items()} for r in table(wb, "タイトル別サマリー", "タイトル")]
        res["timeline"] = [{k: tx(v) for k, v in r.items()} for r in table(wb, "年表", "日付")]
        res["sources"] = [{k: tx(v) for k, v in r.items()} for r in table(wb, "出典", "キー")]
        # 公式サイト（取り込み\公式サイト.json。確かめた URL だけを書く）
        sp = os.path.join(HERE, "公式サイト.json")
        if os.path.exists(sp):
            sites = json.load(open(sp, encoding="utf-8")).get("サイト", {})
            known = {t.get("タイトル") for t in res["titles"]}
            for k in sites:
                if k not in known:
                    warn("公式サイト.json の作品名がタイトル一覧にない: " + k)
            for t in res["titles"]:
                v = sites.get(t.get("タイトル")) or {}
                if v.get("url"):
                    t["_site"] = {"url": v["url"], "checked": v.get("確認日", ""), "note": v.get("メモ", "")}
            print(f"  公式サイト: {sum(1 for t in res['titles'] if t.get('_site'))}作品")
    write("common", res, "MHDATA.common")
    print(f"共通: モンスター {len(res['monsters'])} / 作品 {len(res['titles'])} / 年表 {len(res['timeline'])}")


# ------------------------------------------------------------ シリーズの装備
def parse_skills(s, where):
    out = []
    for part in re.split(r"[,、]", nf(s)):
        part = part.strip()
        if not part:
            continue
        m = re.match(r"^(.+?)\s*[:：]\s*(\d+)$", part)
        if not m:
            warn(f"{where}: スキルの書き方が違う「{part}」（「名前:Lv」）")
            continue
        out.append([m.group(1).strip(), int(m.group(2))])
    return out


def parse_slots(s):
    return sorted([int(x) for x in re.findall(r"\d", nf(s)) if int(x) > 0], reverse=True)


def split_list(s):
    return [x.strip() for x in re.split(r"[,、]", nf(s)) if x.strip()]


# 読み（ひらがな）。pykakasi が入っていれば、スキル・装備の名前に読みを付けて「みきり」で「見切り」を引けるようにする
try:
    import pykakasi
    _kks = pykakasi.kakasi()

    def yomi(t):
        return "".join(x["hira"] for x in _kks.convert(t)) if t else ""
except ImportError:
    yomi = None


def add_yomi(lst):
    if not yomi:
        return
    for x in lst:
        y = yomi(x["n"])
        if y and y != x["n"]:
            x["y"] = y


def build_series(s):
    path = os.path.normpath(os.path.join(HERE, s["装備"]))
    wb = load(path)
    if not wb:
        warn(f"{s['略称']}: 装備Excelが見つからない {path}")
        return False
    R = {nf(r.get("キー")): r.get("値") for r in table(wb, "ルール", "キー")}
    kind_slot = {}
    for p in split_list(R.get("スキル種別→スロットの種類")):
        if "=" in p:
            a, b = p.split("=", 1); kind_slot[a.strip()] = b.strip()
    rules = {
        "parts": split_list(R.get("防具部位")) or ["頭", "胴", "腕", "腰", "脚"],
        "fullBody": nf(R.get("全身防具の部位名")),
        "slotMax": num(R.get("スロット最大Lv")) or 3,
        "slotTypes": split_list(R.get("スロットの種類")) or ["共通"],
        "weaponSlotType": nf(R.get("武器のスロットの種類")) or "共通",
        "armorSlotType": nf(R.get("防具のスロットの種類")) or "共通",
        "charmSlotType": nf(R.get("護石のスロットの種類")) or nf(R.get("防具のスロットの種類")) or "共通",
        "kindToSlot": kind_slot,
        "setKinds": split_list(R.get("セット効果の種別")),
        "customCharm": {"enabled": nf(R.get("鑑定護石")) == "あり", "maxSkills": num(R.get("鑑定護石のスキル数上限")) or 3,
                        "maxSlots": num(R.get("鑑定護石のスロット数上限")) or 3},
        "customWeapon": {"name": nf(R.get("特殊武器")), "skillKinds": split_list(R.get("特殊武器のスキル")),
                         "label": nf(R.get("特殊武器の表示名")) or nf(R.get("特殊武器")),
                         "slots": [int(x) for x in split_list(R.get("特殊武器のスロット")) if str(x).strip().isdigit()]},
        "weaponTypes": split_list(R.get("武器種")),
        "elements": split_list(R.get("属性")),
        "lbMark": nf(R.get("限界突破の記号")),  # 限界突破後の防具を「防具名＋記号」の別装備として出す（無ければ作らない）
    }
    skills = []
    for r in table(wb, "スキル", "スキル名"):
        n = nf(r.get("スキル名"))
        if n:
            sk = {"n": n, "kind": nf(r.get("種別")), "max": num(r.get("最大Lv")), "desc": tx(r.get("概要"))}
            if nf(r.get("分類")):  # 任意の列（攻撃・防御など）。あればシミュと辞典の絞り込みに出る。確認できないものは空欄のまま
                sk["cat"] = nf(r.get("分類"))
            skills.append(sk)
    names = {x["n"] for x in skills}
    sets = collections.defaultdict(list)
    for r in table(wb, "セット効果", "スキル名"):
        n = nf(r.get("スキル名"))
        if n:
            sets[n].append({"need": num(r.get("必要部位数")), "name": tx(r.get("段階名（発動スキル）")), "effect": tx(r.get("効果"))})
    for v in sets.values():
        v.sort(key=lambda x: x["need"] or 0)

    def check(sk, where):
        for n, _ in sk:
            if n not in names:
                warn(f"{s['略称']} {where}: スキル「{n}」がスキルシートに無い")
        return sk

    def uid(prefix, name, used):
        k = prefix + name; used[k] += 1
        return k if used[k] == 1 else f"{k}#{used[k]}"

    used = collections.Counter()
    weapons = []
    for r in table(wb, "武器", "武器名"):
        n = tx(r.get("武器名"))
        if not n:
            continue
        weapons.append({"id": uid("w:", n, used), "t": nf(r.get("武器種")), "n": n, "r": num(r.get("レア度")), "a": num(r.get("攻撃力")),
                        "el": nf(r.get("属性")), "ev": num(r.get("属性値")), "cr": tx(r.get("会心率")), "sl": parse_slots(r.get("スロット")),
                        "sk": check(parse_skills(r.get("スキル"), "武器 " + n), "武器 " + n), "art": nf(r.get("アーティア")) in ("○", "◯", "1", "あり")})
    armor = []
    for r in table(wb, "防具", "防具名"):
        n = tx(r.get("防具名"))
        if not n:
            continue
        p = nf(r.get("部位"))
        if p not in rules["parts"] and p != rules["fullBody"]:
            warn(f"{s['略称']} 防具 {n}: 部位「{p}」がルールの防具部位に無い")
        armor.append({"id": uid("a:", n, used), "s": tx(r.get("シリーズ")), "sx": nf(r.get("接尾辞")), "p": p, "n": n, "d": num(r.get("防御")),
                      "res": [num(r.get(k)) for k in ("火", "水", "雷", "氷", "龍")], "sl": parse_slots(r.get("スロット")),
                      "sk": check(parse_skills(r.get("スキル"), "防具 " + n), "防具 " + n)})
        lbs = parse_slots(r.get("限界突破スロット"))
        if lbs and rules["lbMark"]:
            # 限界突破後（スロットだけ違う）。base は限界突破前の ID。シミュは前で足りるなら前を使う
            b = armor[-1]
            b["lbSl"] = lbs
            armor.append(dict(b, id=b["id"] + rules["lbMark"], n=n + rules["lbMark"], sl=lbs, lb=True, base=b["id"]))
            del armor[-1]["lbSl"]
    decos = []
    for r in table(wb, "装飾品", "装飾品名"):
        n = tx(r.get("装飾品名"))
        if not n:
            continue
        t = nf(r.get("装着先")) or "共通"
        if t not in rules["slotTypes"]:
            warn(f"{s['略称']} 装飾品 {n}: 装着先「{t}」がスロットの種類に無い")
        decos.append({"id": uid("d:", n, used), "n": n, "lv": num(r.get("Lv")), "type": t, "sk": check(parse_skills(r.get("スキル"), "装飾品 " + n), "装飾品 " + n)})
    charms = []
    for r in table(wb, "護石", "護石名"):
        n = tx(r.get("護石名"))
        if not n:
            continue
        charms.append({"id": uid("c:", n, used), "n": n, "r": num(r.get("レア度")), "sk": check(parse_skills(r.get("スキル"), "護石 " + n), "護石 " + n),
                       "sl": [{"type": rules["charmSlotType"], "lv": x} for x in parse_slots(r.get("スロット"))]})
    for lst in (skills, weapons, armor, decos, charms):
        add_yomi(lst)
    if not yomi:
        print("（pykakasi が無いので読みは付けません。ひらがな検索を使うには pip install pykakasi）")
    data = {"id": s["id"], "name": s["名前"], "short": s["略称"], "generated": NOW, "source": os.path.basename(path),
            "rules": rules, "skills": skills, "sets": sets, "weapons": weapons, "armor": armor, "decos": decos, "charms": charms}
    write(s["id"], data, "MHDATA.series." + s["id"] if False else "(MHDATA.series=MHDATA.series||{})['" + s["id"] + "']")
    print(f"{s['略称']}: スキル {len(skills)} / 武器 {len(weapons)} / 防具 {len(armor)} / 装飾品 {len(decos)} / 護石 {len(charms)}")
    return True


def main():
    cfg = json.load(open(os.path.join(HERE, "シリーズ設定.json"), encoding="utf-8"))
    print("取り込み開始", NOW)
    build_common(cfg)
    lst = []
    for s in cfg["シリーズ"]:
        has = bool(s.get("装備")) and build_series(s)
        lst.append({"id": s["id"], "name": s["名前"], "short": s["略称"], "appearCol": s.get("登場作品の列", ""),
                    "titleWords": s.get("作品名に含む語", []), "hasEquip": has})
    write("series-list", {"generated": NOW, "series": lst, "warnings": WARN}, "MHDATA.seriesList")
    print(f"完了。注意 {len(WARN)} 件" + ("（上の [注意] を確認してください）" if WARN else ""))


if __name__ == "__main__":
    main()

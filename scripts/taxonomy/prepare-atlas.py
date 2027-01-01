"""Build only the two browse catalogs. Inputs are local, without credentials.
Usage: python3 scripts/taxonomy/prepare-atlas.py atlas-ready marble-data
marble-data contains topics.json and dependencies.json from withmarbleapp/os-taxonomy
at d0e68328407b5c60a45f1e40bc0ef3a4e601284e (see public/atlas/marble-license.txt).
"""
import csv
import json
import subprocess
import sys
import tempfile
from collections import Counter
from graphlib import TopologicalSorter
from pathlib import Path

cn, marble = map(Path, sys.argv[1:])

def rows(name):
    with (cn / (name + ".csv")).open(encoding="utf-8-sig") as f:
        return list(csv.DictReader(f))

def emit(key, groups, items, relations):
    ids = {item["id"]: i for i, item in enumerate(items)}
    assert len(ids) == len(items)
    topics = [[item.pop("id"), item.pop("sector"), item.pop("ring")] for item in items]
    edges, graph = [], TopologicalSorter()
    for a, b, kind, why in relations:
        if key == "marble" and (a not in ids or b not in ids):
            continue
        assert kind in ("hard", "soft")
        edges.append([ids[a], ids[b], kind, why])
        graph.add(b, a)
    assert len(set((a,b) for a,b,*_ in edges)) == len(edges)
    assert set(graph.static_order()) <= ids.keys()
    print(key, len(items), Counter(t[2] for t in topics), Counter(e[2] for e in edges), flush=True)
    data = dict(id=key, nodes=items, topics=topics, domains=groups, edges=edges)
    with tempfile.TemporaryDirectory() as scratch:
        path = Path(scratch) / "catalog.json"
        path.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
        subprocess.run(["node", Path(__file__).with_name("build-galaxy.mjs"), "--catalog", path], check=True)

def domestic(n):
    ring = ["小学", "初中", "高中"].index(n["stage"][:2])
    sector = {"数与代数":0, "函数":0, "预备知识":0, "图形与几何":1, "几何与代数":1,
              "统计与概率":2, "概率与统计":2, "综合与实践":3, "数学建模活动与数学探究活动":3}[n["strand"]]
    book, note = n["book_volume"], n["placement_evidence"]
    if note == "仅见应用或复习":
        book += "（仅复习或应用）"
    if book == "待核":
        book = "册次待核" if note != "跨册或自设" else "跨册或自设"
    return dict(id=n["id"], name=n["name"], ring=ring, sector=sector, stage=n["stage"],
                order=int(n["grade_range"].split("-")[0]), field=n["strand"], task=n["mastery_task"],
                standard=n["standard_locator"], basis=n["basis"], book=book,
                locator=n["book_locator"], source=note, unit=n["topic"])

def international(n):
    start = n["ageRangeStart"]
    sector = {"Counting & Cardinality":0, "Number Representation & Place Value":0, "Fractions":0,
              "Addition & Subtraction":0, "Multiplication & Division":0, "Geometry":1, "Measurement":1,
              "Data & Statistics":2, "Probability":2, "Algebra":3, "Ratio & Proportion":3,
              "Mathematical Thinking":3}[n["domain"]]
    return dict(id=n["id"], name=n["name"], ring=0 if start < 7 else 1 if start < 11 else 2,
                order=start, sector=sector, stage=f'{start}–{n["ageRangeEnd"]}', field=n["domain"],
                task=n["description"])

emit("cn", ["数与代数", "图形与几何", "统计与概率", "综合与实践"],
     [domestic(n) for n in rows("nodes")],
     [(e["source_id"], e["target_id"], e["type"], e["reason"]) for e in rows("edges")])
topics = json.loads((marble / "topics.json").read_text(encoding="utf-8"))["topics"]
dependencies = json.loads((marble / "dependencies.json").read_text(encoding="utf-8"))["dependencies"]
emit("marble", ["Numbers", "Geometry & measure", "Data & chance", "Algebra & reasoning"],
     [international(n) for n in topics if n["subject"] == "Mathematics"],
     [(e["prerequisiteId"], e["topicId"], e["strength"], e["reason"]) for e in dependencies])

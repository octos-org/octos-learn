#!/usr/bin/env python3
"""Topic coverage count (Learn docs/INSTRUMENT_PLAN.md, section 5.1; step 1.7).

Reads the per-picture tags and derives each topic's tag by COUNTING-RULE.md, for list A (the components on before the
geometry drawing component) and list B (with it). Prints the summary as Markdown.

    python3 count.py            (run in this folder)

Files: topic-index.json (id, domain, start age, number of key pictures; from the taxonomy), tags.json (the first
tagger's tags), check-tags.json (the second tagger's tags for 50 topics drawn with seed 20261203).
"""
import json
from collections import Counter, defaultdict
from pathlib import Path

HERE = Path(__file__).resolve().parent
index = json.loads((HERE / "topic-index.json").read_text())
tags = {entry["id"]: entry["pictures"] for entry in json.loads((HERE / "tags.json").read_text())}
check = {entry["id"]: entry["pictures"] for entry in json.loads((HERE / "check-tags.json").read_text())}

BANDS = [("K-2", lambda age: age <= 7), ("3-5", lambda age: 8 <= age <= 10), ("6-8", lambda age: 11 <= age <= 13)]
ORDER = ["fully", "partly", "not", "no picture needed", "no note"]


def band(age):
    return next(name for name, test in BANDS if test(age))


def topic_tag(pictures, which):
    """COUNTING-RULE.md: one tag per topic from its key pictures' statuses under list `which` ("A" or "B")."""
    if not pictures:
        return "no note"
    real = [picture[which] for picture in pictures if picture[which] != "not_picture"]
    if not real:
        return "no picture needed"
    if all(status == "shown" for status in real):
        return "fully"
    if not any(status in ("shown", "part") for status in real):
        return "not"
    return "partly"


def table(rows, header):
    lines = ["| " + " | ".join(header) + " |", "|" + "---|" * len(header)]
    lines += ["| " + " | ".join(str(cell) for cell in row) + " |" for row in rows]
    return "\n".join(lines)


def share(part, whole):
    return f"{part} of {whole} ({100 * part / whole:.1f}%)" if whole else "0 of 0"


assert len(index) == 514 and set(tags) == {topic["id"] for topic in index}, "every topic is tagged once"
for topic in index:
    assert len(tags[topic["id"]]) == topic["key_pictures"], topic["id"]

out = []
derived = {topic["id"]: {which: topic_tag(tags[topic["id"]], which) for which in "AB"} for topic in index}

# 1. The headline: topics by tag, before and with the geometry drawing component.
counts = {which: Counter(derived[topic["id"]][which] for topic in index) for which in "AB"}
out.append("## Topics by tag\n")
out.append(table([[tag, counts["A"][tag], counts["B"][tag], f"{counts['B'][tag] - counts['A'][tag]:+d}"] for tag in ORDER],
                 ["Tag", "Before the geometry drawing component", "With it", "Change"]))
out.append(f"\nTopics fully shown: **{share(counts['A']['fully'], 514)}** before, **{share(counts['B']['fully'], 514)}** with it.\n")

# 2. The two companions.
pictures = [(topic, picture) for topic in index for picture in tags[topic["id"]]]
real = [(topic, picture) for topic, picture in pictures if picture["A"] != "not_picture"]
out.append("## The two companions\n")
rows = []
for which, name in (("A", "Before"), ("B", "With it")):
    shown = sum(1 for _topic, picture in real if picture[which] == "shown")
    part = sum(1 for _topic, picture in real if picture[which] == "part")
    any_shown = sum(1 for topic in index if any(picture[which] == "shown" for picture in tags[topic["id"]]))
    rows.append([name, share(shown, len(real)), share(part, len(real)), share(any_shown, 514)])
out.append(table(rows, ["", "Key pictures shown", "Key pictures shown in part", "Topics with at least one key picture shown"]))
out.append(f"\n{len(pictures)} key pictures in all; {len(pictures) - len(real)} are not pictures (written maths, words, real activities), leaving {len(real)}.\n")

# 3. By age band and by domain.
for title, key in (("By age band (the topic's start age)", lambda topic: band(topic["start_age"])), ("By domain", lambda topic: topic["domain"])):
    groups = defaultdict(list)
    for topic in index:
        groups[key(topic)].append(topic)
    names = [name for name, _test in BANDS] if "band" in title else sorted(groups, key=lambda name: -len(groups[name]))
    rows = []
    for name in names:
        members = groups[name]
        full = {which: sum(1 for topic in members if derived[topic["id"]][which] == "fully") for which in "AB"}
        partly = {which: sum(1 for topic in members if derived[topic["id"]][which] == "partly") for which in "AB"}
        group_real = [picture for topic in members for picture in tags[topic["id"]] if picture["A"] != "not_picture"]
        shown = {which: sum(1 for picture in group_real if picture[which] == "shown") for which in "AB"}
        rows.append([name, len(members), full["A"], full["B"], partly["A"], partly["B"], f"{shown['A']} of {len(group_real)}", f"{shown['B']} of {len(group_real)}"])
    out.append(f"## {title}\n")
    out.append(table(rows, ["", "Topics", "Fully, before", "Fully, with it", "Partly, before", "Partly, with it", "Key pictures shown, before", "Key pictures shown, with it"]))
    out.append("")

# 4. What the geometry drawing component changed.
moved = Counter((derived[topic["id"]]["A"], derived[topic["id"]]["B"]) for topic in index if derived[topic["id"]]["A"] != derived[topic["id"]]["B"])
better = sum(1 for _topic, picture in real if picture["A"] != picture["B"])
out.append("## What the geometry drawing component changed\n")
out.append(f"- Key pictures whose status improved: {better} of {len(real)}.")
for (before, after), number in sorted(moved.items(), key=lambda item: -item[1]):
    out.append(f"- Topics that moved from {before} to {after}: {number}.")
out.append("")

# 5. What would show the rest (list B): one count per key picture that is `part` or `not`.
would = Counter(picture["would"].split(":")[0] + (":" + picture["would"].split(":")[1] if picture["would"].startswith("ext:") else "") for _topic, picture in real if picture["B"] in ("part", "not"))
topics_would = defaultdict(set)
for topic, picture in real:
    if picture["B"] in ("part", "not"):
        name = picture["would"] if not picture["would"].startswith("other:") else "other"
        topics_would[name].add(topic["id"])
out.append("## What would show the rest (with the geometry drawing component on)\n")
out.append(table([[name, number, len(topics_would[name])] for name, number in would.most_common()], ["Instrument or extension", "Key pictures", "Topics"]))
out.append("")

# 6. The components that show pictures today (list B).
used = Counter(picture["component"] for _topic, picture in real if picture["B"] == "shown")
out.append("## Which components show the key pictures (with the geometry drawing component on)\n")
out.append(table([[name, number] for name, number in used.most_common()], ["Component", "Key pictures shown"]))
out.append("")

# 7. The check: a second tagger on 50 topics.
assert len(check) == 50 and set(check) <= set(tags)
out.append("## The check: a second tagger on 50 topics\n")
rows = []
for which, name in (("A", "Before"), ("B", "With it")):
    same_topic = sum(1 for topic_id, mine in check.items() if topic_tag(mine, which) == derived[topic_id][which])
    pairs = [(first[which], second[which]) for topic_id, mine in check.items() for first, second in zip(tags[topic_id], mine)]
    same_picture = sum(1 for first, second in pairs if first == second)
    rows.append([name, share(same_topic, 50), share(same_picture, len(pairs))])
out.append(table(rows, ["", "Topics with the same derived tag", "Key pictures with the same status"]))
confusion = Counter((first["B"], second["B"]) for topic_id, mine in check.items() for first, second in zip(tags[topic_id], mine) if first["B"] != second["B"])
out.append("\nWhere the two disagreed on a key picture (with it; first tagger → second tagger): "
           + "; ".join(f"{first} → {second}: {number}" for (first, second), number in confusion.most_common()) + ".")
full_first = sum(1 for topic_id in check if derived[topic_id]["B"] == "fully")
full_second = sum(1 for mine in check.values() if topic_tag(mine, "B") == "fully")
out.append(f"\nOn these 50 topics the first tagger has {full_first} fully shown (with it) and the second has {full_second}.")

print("\n".join(out))

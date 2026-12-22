"""Builds index.json, the package index `pkg` and `apt` read on the phone.

    python3 -I make-index.py <Packages> <Contents-aarch64.gz> <mirrors.json> <day> > index.json

Packages and Contents-aarch64.gz come from https://packages.termux.dev/apt/termux-main/dists/stable (its robots.txt keeps
programs out, so the simulation itself never asks that server). Only facts are kept: names, versions, sizes, dependencies,
one-line descriptions and the commands a package installs.
"""
import gzip, json, re, sys

packages_file, contents_file, mirrors_file, day = sys.argv[1:]

commands = {}
line_of = re.compile(r"data/data/com\.termux/files/usr/bin/(?:applets/)?([^/\s]+)\s+(\S+)$")
for line in gzip.open(contents_file, "rt", errors="replace"):
    match = line_of.match(line)
    if match and match[1] != "[":
        for name in match[2].split(","):
            commands.setdefault(name.split("/")[-1], set()).add(match[1])
# Set up by update-alternatives after installing, so not in the file list.
for name, extra in {"vim": ["vim", "vi", "vimdiff", "ex", "view"], "nodejs-lts": ["node", "npm", "npx"]}.items():
    commands.setdefault(name, set()).update(extra)

plain = lambda text: ",".join(
    " ".join(re.sub(r"\([^)]*\)", "", choice).strip() for choice in part.split("|")[:1]) for part in text.split(",") if part.strip()
)
packages = {}
for block in open(packages_file, encoding="utf-8").read().split("\n\n"):
    field = dict(line.split(": ", 1) for line in block.split("\n") if ": " in line and line[0] != " ")
    if "Package" not in field:
        continue
    needs = ",".join(filter(None, [plain(field.get("Pre-Depends", "")), plain(field.get("Depends", ""))]))
    row = [field["Version"], int(field["Size"]), int(field["Installed-Size"]), field["Description"], needs]
    row += [plain(field.get("Recommends", "")), plain(field.get("Suggests", "")), plain(field.get("Provides", ""))]
    row += [" ".join(sorted(commands.get(field["Package"], [])))]
    row += [field.get("Homepage", ""), 1 if field.get("Essential") == "yes" else 0]
    while row and not row[-1]:
        row.pop()
    packages[field["Package"]] = row

json.dump({"day": day, "mirrors": json.load(open(mirrors_file)), "packages": packages}, sys.stdout, ensure_ascii=False, separators=(",", ":"))

#!/usr/bin/env python3
"""Generate checked, theme-safe assets from the owner-approved library SVG."""

import argparse
import copy
import json
from pathlib import Path
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "branding" / "log-drishti.svg"
METADATA = ROOT / "branding" / "log-drishti.json"
OUT = ROOT / "apps" / "dashboard" / "public" / "brand"
SVG_NS = "http://www.w3.org/2000/svg"
ET.register_namespace("", SVG_NS)

# The upstream README's documented dark-mode props, not new artwork.
DARK = {
    "eye": "#82abf9",
    "prompt": "#e5ecf6",
    "cursor": "#38dbc4",
    "log": "#ffffff",
    "drishti": "#ffffff",
}
MARK_SLOTS = {"eye", "prompt", "cursor"}


def variant(source, *, dark=False, compact=False):
    result = copy.deepcopy(source)
    for group in list(result):
        slot = group.attrib["data-fill-slot"]
        if compact and slot not in MARK_SLOTS:
            result.remove(group)
        elif dark:
            group.set("fill", DARK[slot])
    if compact:
        # The original eye/prompt/cursor occupy the left 98 units.
        result.set("viewBox", "0 0 98 88")
    ET.indent(result, space="  ")
    return ET.tostring(result, encoding="utf-8") + b"\n"


def generated_assets():
    source_bytes = SOURCE.read_bytes()
    source = ET.fromstring(source_bytes)
    metadata = json.loads(METADATA.read_text(encoding="utf-8"))
    if source.tag != f"{{{SVG_NS}}}svg" or source.attrib.get("viewBox") != "0 0 412 88":
        raise ValueError("Unexpected upstream logo dimensions")
    defaults = {key: value["default"] for key, value in metadata["colorSlots"].items()}
    groups = list(source)
    slots = [group.attrib.get("data-fill-slot") for group in groups]
    if len(slots) != len(DARK) or set(slots) != set(DARK) or set(defaults) != set(DARK):
        raise ValueError("Upstream logo color slots changed")
    for group in groups:
        if (
            group.tag != f"{{{SVG_NS}}}g"
            or group.attrib.get("fill") != defaults[group.attrib["data-fill-slot"]]
            or set(group.attrib) - {"data-fill-slot", "fill", "fill-rule"}
        ):
            raise ValueError("Unexpected upstream group")
        for path in group:
            if path.tag != f"{{{SVG_NS}}}path" or not path.attrib.get("d") or set(path.attrib) - {"d", "fill-rule"} or list(path):
                raise ValueError("Logo must contain only the approved path geometry")
    return {
        "log-drishti.svg": source_bytes,
        "log-drishti-dark.svg": variant(source, dark=True),
        "log-drishti-mark.svg": variant(source, compact=True),
        "log-drishti-mark-dark.svg": variant(source, dark=True, compact=True),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="verify assets without writing")
    args = parser.parse_args()
    assets = generated_assets()
    if not args.check:
        OUT.mkdir(parents=True, exist_ok=True)
    for name, content in assets.items():
        path = OUT / name
        if args.check:
            if not path.is_file() or path.read_bytes() != content:
                raise SystemExit(f"Out of date brand asset: {path.relative_to(ROOT)}")
        else:
            path.write_bytes(content)
    print(f"{'Verified' if args.check else 'Generated'} {len(assets)} library-derived brand assets.")


if __name__ == "__main__":
    main()

"""The watcher: turns a screen recording (a folder of frames) into the steps of a job.

    python -m orkestra.watcher <frames_dir> [--out procedures/learned.json]

It reports what the person did, and also what was on screen that they never opened. That second list
is where a copied job hides its gaps. The configured endpoint must support image inputs.
"""
from __future__ import annotations

import base64
import json
import sys
from pathlib import Path

from .model import LiveModel, parse_json

INSTRUCTIONS = (
    "These are screenshots, in order, of a person doing one job in a company system. "
    "Work out the job and list the steps they took, one short imperative sentence each, in order. "
    "Name the job as a short verb phrase of at most six words, such as 'pay an approved claim'. "
    "Only include what the screenshots show. Then list the menu tabs or pages that are visible on screen "
    "but that the person never opened. "
    "If a transcript of what the person said while working is given, use it: it tells you why they did each "
    "step and what they would do otherwise. Put any rule they stated aloud (for example 'if it is not approved "
    "I send it back') in rules_said, in their words. Never invent a rule they did not say. "
    'Reply with one JSON object and nothing else: {"job": "...", "system": "...", "steps": ["..."], "rules_said": ["..."], '
    '"visible_but_never_opened": ["..."], "decision_inputs": ["what the person looked at before the final action"]}')


def watch(frames_dir: str, model: str | None = None, narration: str | None = None) -> dict:
    frames = sorted(Path(frames_dir).glob("*.jp*g")) + sorted(Path(frames_dir).glob("*.png"))
    if not frames:
        raise FileNotFoundError(f"no frames in {frames_dir}")
    client = LiveModel(model=model, role="WATCHER")
    said = f"\n\nTranscript of what the person said while working:\n{narration.strip()[:3000]}" if narration and narration.strip() else ""
    content = [{"type": "text", "text": INSTRUCTIONS + said}]
    for f in frames:
        kind = "png" if f.suffix == ".png" else "jpeg"
        content.append({"type": "image_url", "image_url": {
            "url": f"data:image/{kind};base64," + base64.b64encode(f.read_bytes()).decode()}})
    out = client.complete([{"role": "user", "content": content}], temperature=0.2, max_tokens=4000, timeout=120)
    learned = parse_json(out["choices"][0]["message"].get("content") or "")
    learned.update(frames=len(frames), watched_by=client.name, usage=out.get("usage"), heard=bool(said))
    return learned


def look(picture: str, claim: str, model: str | None = None) -> dict:
    """A second pair of eyes: read one screenshot (a data: URL) and say what the screen shows happened to the claim."""
    client = LiveModel(model=model, role="WATCHER")
    ask = (f"This is a screenshot of a company's payment system, taken after an agent handled claim {claim}. Read the "
           "screen. Reply as JSON only: {\"outcome\": \"paid\" or \"held\" or \"sent back\" or \"not finished\", "
           "\"read\": the exact message on the screen that tells you, at most 20 words}.")
    content = [{"type": "text", "text": ask}, {"type": "image_url", "image_url": {"url": picture}}]
    result = client.complete([{"role": "user", "content": content}], temperature=0, max_tokens=600, timeout=60)
    out = parse_json(result["choices"][0]["message"].get("content") or "")
    return {"outcome": str(out.get("outcome", "")).lower().replace("_", " "), "read": str(out.get("read", ""))[:160], "by": client.name.split("/")[-1]}


def main(argv: list[str] | None = None) -> int:
    argv = argv or sys.argv[1:]
    if not argv:
        print("usage: python -m orkestra.watcher <frames_dir> [--out file.json]")
        return 2
    learned = watch(argv[0])
    if "--out" in argv:
        Path(argv[argv.index("--out") + 1]).write_text(json.dumps(learned, indent=2))
    print(json.dumps(learned, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

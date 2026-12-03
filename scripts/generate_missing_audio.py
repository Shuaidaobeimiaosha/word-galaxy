#!/usr/bin/env python3
"""Generate missing PEP word pronunciations in separate UK and US voices.

Voices: en-GB-SoniaNeural (UK), en-US-AriaNeural (US).
Existing recordings are never overwritten.
"""
import asyncio
import json
import re
from pathlib import Path

import edge_tts

ROOT = Path(__file__).resolve().parents[1]
ATLAS = ROOT / "public" / "atlas"
VOICE = {"uk": "en-GB-SoniaNeural", "us": "en-US-AriaNeural"}
BITS = {"uk": 2, "us": 4, "uk_local": 32, "us_local": 64}
CHUNK_SIZE = 100
MAX_CONCURRENT = 3
RETRIES = 5

def safe_id(value: str) -> str:
    if not re.fullmatch(r"[A-Za-z0-9_-]+", value):
        raise ValueError(f"Unsafe word id: {value!r}")
    return value

async def synthesize(text: str, voice: str, target: Path):
    target.parent.mkdir(parents=True, exist_ok=True)
    if target.exists() and target.stat().st_size > 1000:
        return
    last_error = None
    for attempt in range(RETRIES):
        try:
            await edge_tts.Communicate(text=text, voice=voice, rate="+0%", volume="+0%").save(str(target))
            data = target.read_bytes()
            if len(data) <= 1000 or not (data.startswith(b"ID3") or (len(data) > 2 and data[0] == 0xFF and (data[1] & 0xE0) == 0xE0)):
                raise RuntimeError(f"Invalid/empty MP3 generated for {text!r} ({len(data)} bytes)")
            return
        except Exception as exc:
            last_error = exc
            target.unlink(missing_ok=True)
            await asyncio.sleep(2 ** attempt)
    raise RuntimeError(f"Failed to synthesize {text!r} with {voice}: {last_error}")

async def main():
    index_path = ATLAS / "index.json"
    index = json.loads(index_path.read_text(encoding="utf-8"))
    words = index["words"]
    missing = []
    for row in words:
        media = int(row[6])
        has_uk, has_us = bool(media & BITS["uk"]), bool(media & BITS["us"])
        if has_uk != has_us:
            raise RuntimeError(f"Unexpected one-sided accent media flags for {row[0]}: {media}")
        if not (media & BITS["uk_local"]) or not (media & BITS["us_local"]):
            missing.append({"id": safe_id(row[0]), "word": row[1]})

    semaphore = asyncio.Semaphore(MAX_CONCURRENT)
    async def one(item, accent):
        async with semaphore:
            target = ATLAS / "audio" / accent / f'{item["id"]}.mp3'
            await synthesize(item["word"], VOICE[accent], target)

    jobs = [one(item, accent) for item in missing for accent in ("uk", "us")]
    if jobs:
        await asyncio.gather(*jobs)

    # Verify the complete output set before changing any metadata.
    for item in missing:
        for accent in ("uk", "us"):
            target = ATLAS / "audio" / accent / f'{item["id"]}.mp3'
            if not target.exists() or target.stat().st_size <= 1000:
                raise RuntimeError(f"Missing/invalid final file: {target}")

    # Update compact index media flags.
    by_id = {}
    for row in words:
        if row[0] in {item["id"] for item in missing}:
            row[6] = int(row[6]) | BITS["uk"] | BITS["us"] | BITS["uk_local"] | BITS["us_local"]
            by_id[row[0]] = True

    # Update full entry chunks with the same flags.
    chunk_count = (len(words) + CHUNK_SIZE - 1) // CHUNK_SIZE
    for chunk_no in range(chunk_count):
        path = ATLAS / "entries" / f"{chunk_no}.json"
        entries = json.loads(path.read_text(encoding="utf-8"))
        changed = False
        for entry in entries:
            if entry["id"] in by_id:
                entry["m"] = int(entry["m"]) | BITS["uk"] | BITS["us"] | BITS["uk_local"] | BITS["us_local"]
                changed = True
        if changed:
            path.write_text(json.dumps(entries, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")

    index_path.write_text(json.dumps(index, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"Generated and verified {len(missing) * 2} recordings for {len(missing)} words.")
    print(f"UK voice: {VOICE['uk']}; US voice: {VOICE['us']}")
    print("Existing recordings were preserved.")

if __name__ == "__main__":
    asyncio.run(main())

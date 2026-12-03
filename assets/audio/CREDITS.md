# Audio credits

**Every sound and music loop in the game is currently synthesized in code** – there are no third-party audio files in
the repository, so there is nothing to credit and no licence to track.

- Definitions: `src/audio/manifest.ts` (one entry per sound id, with bus, gain, range and loop flag)
- Generator: `src/audio/synth.ts` (tones, filtered noise, echo – deterministic, rendered on first use)
- Music: four synthesized layers (menu / explore / tension / combat) in A minor, 90 BPM, 4-bar loops, written for this game.

## Replacing a placeholder with a real file

1. Only **CC0** (public domain) files. No copyrighted music, no "free for personal use", no attribution-required licences unless added here.
2. Put the file in `public/audio/` (ogg or mp3, mono for positional sounds).
3. Set `url: "audio/<file>"` on the sound's entry in `src/audio/manifest.ts`. The synth stays as the fallback if loading fails.
4. Add a row below.

| Sound id | File | Author | Source URL | Licence |
|---|---|---|---|---|
| – | – | – | – | – |

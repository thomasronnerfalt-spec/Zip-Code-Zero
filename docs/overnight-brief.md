# Overnight run brief (2026-12-04)

Added by the user as an autonomous overnight task. Also: apply the regional style packs (docs/regional-style-packs.md) for Sweden (`nordic-stone-city` + `nordic-villa`).

Overnight run – work autonomously, don't wait for answers.

1. Audit: check status against the spec (incl. design update, graphics milestone 6c/6d and playtest bot 6e). List what's done/missing in NIGHT_REPORT.md first.
2. Finish M10 (mission variety + place-based gameplay) if not done.
3. Playtest bot (section 6e). If game logic is not yet a deterministic headless sim separate from rendering, refactor it first – without changing gameplay. Prove it with a test that replays the same seed + command log and gets identical results.
4. Run the bots: all 4 profiles × all mission types × fixtures + 20 random levels, 20 runs each. Produce the HTML report with balance targets pass/fail and outlier levels.
5. Run tuning sweeps on the 3–5 parameters that most affect failed targets. Do NOT change tuning.ts – write recommended values with the data behind them in the report.
6. If time remains: M11 (neighboring tiles & campaign map).

Rules: never stop to ask; log choices in DECISIONS.md; tests must pass; commit and push after each step. If blocked, skip and note why.
End with NIGHT_REPORT.md: done/not done, top 5 balance findings, recommended tuning changes, levels that are broken, replays worth watching, suggested next step.

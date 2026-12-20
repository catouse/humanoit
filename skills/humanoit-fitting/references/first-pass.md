# Get evidence in the first ten minutes

For an editable match with a 30-minute target, run one end-to-end pass before building any new tooling. Check the time from the actual brief. Record the first usable render, first local discrepancy, first candidate surviving a second view, and reopen. Include setup, failed attempts and provider time in elapsed time. If a scan is pending, work from photographs in parallel. Report an unavailable dependency explicitly.

Start in the repo with dependencies installed. The browser commands need Chrome, a local **development** editor and the required Creator packages. Confirm its origin and checkout. Use a fresh, private study directory outside Git. These isolated comparisons leave the user's project untouched.

```sh
export HUMANOIT_URL=http://127.0.0.1:5848/editor
study=$(mktemp -d)
```

## Standing drawings

```sh
node scripts/fit/drawing.mjs --front "$front" --side "$side" --back "$back" --preset asian --out "$study/body"
```

Use actual source paths. Omit missing views. Choose `neutral` (default) or `asian` (Petite). The default uses an existing illustrated head. Use `--native` for the underlying head and `--fixed` to hold the cameras. A character that needs a new face rig is a separate scope.

Open `fit.png`, `before.png`, the two rear obliques and `report.json`. Compare original → old body under new cameras → shared pose → Side gesture. Check the weakest local crops and both hands, even with excellent overall overlap. Review signed edge differences where the arm may obscure the waist, intersections, sole support and the relief between the shoulder blades. An inferred back strip cannot establish unseen fidelity. Use the same starter and inputs in the delivery editor under **References → Drawings → Body + pose → Auto Align**. Verify the actual result. The command creates evidence only.

## Portrait with a private head mesh

```sh
node scripts/precision/fit-reference.mjs "$mesh" --out "$study/source"
# For a complete bald scan add --intensive to the second command.
# Open overview.png at original size. Fill the seven entries in marks.json.
node scripts/precision/fit-reference.mjs "$mesh" --marks "$study/source/marks.json" \
  --guard-motion --refine --out "$study/fit"
node scripts/fit/portrait-proof.mjs "$study/fit/candidate.face.json" \
  --reference "$front" --compare-front --out "$study/views"
```

- The overview is 900 × 900 px. Use `--turn 90`, 180 or 270 on the first command if necessary. Use pixel pairs from top left, reading the labels for each vertex. Verify the nose base and chin on the actual surface. Reuse a matching **Fit sliders → Report** instead of marking again. Check older reports without a file hash by sight. The editor also accepts `marks.json` via **Load marks**.
- The CLI starts on Petite. For a prior pass use `--baseline "$prior"` on the solve and proof commands. A binary Creator baseline produces `candidate.face`. Use the actual output filename. Do not start from a finished answer when testing a fresh run. Keep the same source, initial identity and marks to compare solve variants. A new baseline changes registration and sample eligibility.
- **Full head.** `--intensive` implies guarded motion and refinement. Check `detail.before`, `detail.after`, `detail.passes` and `detail.triangles` as described in the [face guide](../../humanoit-face/SKILL.md). For a fixed-registration comparison use the same marks and baseline with `--edited "$candidate" --inspect-edit` to measure volume and triangle centers without modifying the candidate.
- **Read the result before importing.** Exit 1 signals remaining motion flags. Inspect the failing pose. Exit 2 means setup or fitting failed. The first pass adjusts native sliders. `--guard-motion` tries backing out implicated eye edits if a blink triggers a warning. `--refine` tries a sparse, bounded layer of precision points on reliable broad skin. Either can decline. Review `guardMotion`, `points`, `motion` and any regional regressions. Check pupil placement, asymmetry and expression yourself.
- In `report.json` compare `history[0].validation`, the last slider step and `candidate`. Check the worst regional p90 and exclusions. `coverage` independently samples the crown, rear skull and ears against the uncut scan. `probes` measures individual trial sliders and peak displacement of reserved facial skin. These trials are independent and unapplied. Verify that the proxy actually has the relevant anatomy before using any difference. Hair, fused ears, missing regions and registration error can dominate.
- Inspect `views/sheet.png`. It shows the original separately and uses repeatable cameras for the bare head, neutral angles, half blink, open jaw and under-jaw shading. It does not register the photo, fit pigment, show the final groom or validate contacts. Load the candidate via the editor's face file controls. Recheck on the intended body. Solve the eyes, lips, skin and light with the [face guide](../../humanoit-face/SKILL.md). Keep a full project or face preset for appearance settings outside the interchange file.

For a clear, single frontal portrait, `--compare-front` adds `front.png` and `front.rows` to the proof report. It needs the local face landmark package. If detection fails the proof still exists and the command exits 1. Omit the flag for a non-frontal view.

Read candidate minus reference on a common grid with **180 px between eye-opening centers**. Left and right refer to the image. Positive inward means closer to the nose on that eye. Positive Y means lower. Check lid opening, mouth width, chin height and lip contact against the image. These estimates remove scale, tilt and translation. Yaw, expression, lighting and lens differences remain. Do not sculpt to a detector error.

## Get an editable portrait and compare the stages

For a realistic JSON face with a front photo, use this directly after the scan fit. It includes a front comparison, so the separate bare-head proof above is optional when you only need an appearance study.

```sh
node scripts/fit/portrait-style.mjs "$study/fit/candidate.face.json" \
  --reference "$front" --fit skin,brows,lighting,lips --compare-front --motion --out "$study/look"
```

Open `look/front.png` and `look/sheet.png`. Check the original and the weakest angle. Look for a lip tint that got stronger while the shape stayed fixed, a swapped cheek gradient, or a new gaze mismatch. Each row writes three files. Continue from the best **.recipe.json** to keep the maps, makeup and lighting. Use **.face.json** for precision and motion checks. Open **.humanoit** to inspect a private editable project on Petite. It excludes the reference images. A score or successful reopen cannot approve the result. See [stages, profile input, controlled alternatives and motion](../../humanoit-face/references/style.md).

## Recheck after hand edits

A polished still can introduce new blink failures. Keep the original JSON face, the edited JSON face and the same scan marks. This reruns the comparison on the changed face and skips fitting sliders from scratch.

```sh
node scripts/precision/fit-reference.mjs "$mesh" --marks "$study/source/marks.json" \
  --baseline "$original" --edited "$polished" --guard-motion --out "$study/check"
node scripts/fit/portrait-proof.mjs "$study/check/candidate.face.json" \
  --baseline "$polished" --reference "$front" --compare-front --out "$study/check-views"
```

Use the same underlying identity and neck placement. With no baseline the CLI assumes Neutral. Start with the existing project saved privately. The guard can back off deliberate eye edits such as iris height, either globe depth or eyelid opening. Compare both pupils, eyelid folds and the original expression before accepting any changes. Inspect `guardMotion.restored` for signed changes relative to the polished face. A clean sweep only checks the sampled skin triangles. Preserve appearance settings on the actual character when transferring an approved correction. Repeat after subsequent edits.

## At minute 10

Give a short progress update with a comparison the user can inspect privately, the largest **specific** miss, an unaffected neighbor and the next test. State what was actually started from and whether the delivery checks still fit. For example, “The front outline matches, but the rear fingers remain straight. A finger bend moved the wrist as well. I'll isolate arm clearance before changing hand proportions.” If the reference is unavailable or an expensive operation is running, report its state and the independent evidence already available.

- **On track** means an editable candidate or a reproducible fit, matched views, one revealing failure identified or tested, and a correction with a measurable expected effect. A mean score or a progress bar alone is insufficient.
- **Change course** if two attempts at the same miss neither improve it nor explain the failure, if a protected neighbor shifts, or if the gain comes only from the camera. Restore the best checkpoint. Check alignment, control locks, pose compensation, missing geometry and rendering separately. Avoid launching another broad sweep.
- **By minute 20** compare one corrected batch to the baseline with the same crops, views and motion. Select the better complete result. If a different expression, a new solver or a missing asset is required, name it and revise the estimate.
- **Reserve the last five minutes** for the requested saved result, reopen, assembled comparison, residual issues and handoff. Respect user approval gates. A deadline does not turn an unchecked draft into a match.

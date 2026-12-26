# Standard exercise mapping audit — 2026-12-26

Owner-requested audit of the full 458-name standard map, based on main 
`58d00e6b2d1f980a89682e1bbc3c56f2cfacf8a2`. This is a review of public
standard exercise names only: no user exercise, workout, credentials, production
database or historical activity was accessed for development. The candidate is
not a release, deployment or device/Garmin acceptance record.

## Result and method

- Inspected all 458 translations individually for movement pattern, muscle/action
  representation, equipment, posture, explicit loading and spurious specificity
  against the repository's exported Garmin FIT SDK 21.208.0 profile, and every
  pair again against @garmin/fitsdk 21.223.0, the version the TS lock selects.
- A second, independent review added two corrections (Lateral Raise (Band),
  Spider Curl (Dumbbell)) and found no better supported code for the other 37
  category-only pairs or the four neck exercises.
- 92 standard names corrected; 366 retained. 428 existing global template
  IDs checked; 83 pairs changed with their titles, 345 unchanged. No keys or IDs
  added or deleted, no normalized-key collisions. The 30 standard names lacking
  a committed global template ID are not new claims about current Hevy coverage.
- No invalid catalog pair or duplicate name before/after. Two stale inline
  comments before, zero after. Candidate: 417 named exercises, 37 intentional
  category-only sentinel pairs (65535), four explicit UNKNOWN neck exercises.
  Those four are deliberately blocked by the strict engine.
- 125 existing Python lookup fixture cases refreshed (24 outputs changed).
  92 targeted semantic regression cases cover both language paths, the candidate
  FIT enum strings, synthetic strict payload encoding and override precedence.
  The generic warning and strict rejection of unsupported categories remain.
- The offline `scripts/gen_template_map.py --refresh-existing` command re-derives
  only committed IDs/titles and rejects missing titles or malformed/duplicate IDs.
  Then `scripts/gen_typescript_map.py` generates both TS tables. This is cheaper
  than live refetching and prevents localized workouts from silently using the old pair.
- The UI's category-only default and hint now use the FIT unset value 65535.
  Explicit 0 is preserved when editing a named exercise; 0 is not a generic
  placeholder. Quick mapping uses the same default. Existing stored mappings and
  the API's historical omitted-subcategory default are not changed.

## Remaining limits

The strict set encoder deliberately supports categories 0–32. Do not copy
valid FIT-only entries into the table merely because their names are better:
the existing category check would block those workouts (or older paths would
degrade them). Examples: banded exercises (37), suspension (49), sled (45),
pose/yoga (36), indoor cycle (41), indoor row (42), stair stepper (47) and
treadmill (52). A separate compatibility change would need evidence that Garmin's
actual set endpoint accepts these categories and names, synthetic negative
controls and normal independent qualification. No such acceptance is claimed.
Keep cardio machines in CARDIO as the existing regression contract requires.

A leg-extension machine does not have a verified dedicated quadriceps-machine
code in the supported catalogue. The old Crunch-category leg_extensions label
is retained as a known limitation; the available banded leg extension is neither
the same equipment nor in an allowed set category. Seated hip-adduction and
machine-specific variants also remain approximations. The four neck exercises
remain explicitly UNKNOWN and are not given a fabricated alternative.
No current live Hevy global template catalogue or Garmin UI was read for this
public-code audit; coverage of newly added global templates and actual Garmin
display are not asserted. The existing user-specific mapping precedence and
all production safety controls remain as-is.

## Individual decisions

`Retained` means no stronger supported correction was established, not proof
of a perfectly equivalent exercise in Garmin Connect. `Retained · limitation`
flags an approximation or compatibility exception; `Retained · generic` and
`Retained · blocked` identify intentional non-specific and blocked mappings.
Changed generic labels are deliberately preferable to demonstrably unrelated
specific movements. This dated evidence is not a second runtime source of truth.

| Hevy standard title | Previous FIT pair and name | Reviewed FIT pair and name | Disposition and rationale |
| --- | --- | --- | --- |
| Bench Press (Barbell) | 0/1 barbell_bench_press | 0/1 barbell_bench_press | Retained — Compatible with the named movement; no stronger supported correction established. |
| Bench Press (Cable) | 0/20 single_arm_cable_chest_press | 0/20 single_arm_cable_chest_press | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Bench Press (Dumbbell) | 0/6 dumbbell_bench_press | 0/6 dumbbell_bench_press | Retained — Compatible with the named movement; no stronger supported correction established. |
| Bench Press (Smith Machine) | 0/22 smith_machine_bench_press | 0/22 smith_machine_bench_press | Retained — Compatible with the named movement; no stronger supported correction established. |
| Bench Press - Close Grip (Barbell) | 0/4 close_grip_barbell_bench_press | 0/4 close_grip_barbell_bench_press | Retained — Compatible with the named movement; no stronger supported correction established. |
| Bench Press - Wide Grip (Barbell) | 0/25 wide_grip_barbell_bench_press | 0/25 wide_grip_barbell_bench_press | Retained — Compatible with the named movement; no stronger supported correction established. |
| Decline Bench Press (Barbell) | 0/5 decline_dumbbell_bench_press | 0/5 decline_dumbbell_bench_press | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Decline Bench Press (Dumbbell) | 0/5 decline_dumbbell_bench_press | 0/5 decline_dumbbell_bench_press | Retained — Compatible with the named movement; no stronger supported correction established. |
| Decline Bench Press (Machine) | 0/5 decline_dumbbell_bench_press | 0/5 decline_dumbbell_bench_press | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Decline Bench Press (Smith Machine) | 0/22 smith_machine_bench_press | 0/22 smith_machine_bench_press | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Feet Up Bench Press (Barbell) | 0/1 barbell_bench_press | 0/1 barbell_bench_press | Retained · limitation — Preserves the broad movement; this named technique, grip, angle, stance or starting position has no exact supported code established. |
| Floor Press (Barbell) | 0/3 barbell_floor_press | 0/3 barbell_floor_press | Retained — Compatible with the named movement; no stronger supported correction established. |
| Floor Press (Dumbbell) | 0/7 dumbbell_floor_press | 0/7 dumbbell_floor_press | Retained — Compatible with the named movement; no stronger supported correction established. |
| Incline Bench Press (Barbell) | 0/8 incline_barbell_bench_press | 0/8 incline_barbell_bench_press | Retained — Compatible with the named movement; no stronger supported correction established. |
| Incline Bench Press (Dumbbell) | 0/9 incline_dumbbell_bench_press | 0/9 incline_dumbbell_bench_press | Retained — Compatible with the named movement; no stronger supported correction established. |
| Incline Bench Press (Smith Machine) | 0/8 incline_barbell_bench_press | 0/10 incline_smith_machine_bench_press | Corrected — Exact incline Smith-machine press. |
| Incline Chest Press (Machine) | 0/9 incline_dumbbell_bench_press | 0/9 incline_dumbbell_bench_press | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Iso-Lateral Chest Press (Machine) | 0/6 dumbbell_bench_press | 0/6 dumbbell_bench_press | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Chest Press (Band) | 0/1 barbell_bench_press | 22/0 chest_press_with_band | Corrected — Exact band chest press in a supported category. |
| Chest Press (Machine) | 0/22 smith_machine_bench_press | 0/22 smith_machine_bench_press | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Dumbbell Squeeze Press | 0/6 dumbbell_bench_press | 0/6 dumbbell_bench_press | Retained · limitation — Preserves the broad movement; this named technique, grip, angle, stance or starting position has no exact supported code established. |
| Hex Press (Dumbbell) | 0/6 dumbbell_bench_press | 0/6 dumbbell_bench_press | Retained · limitation — Preserves the broad movement; this named technique, grip, angle, stance or starting position has no exact supported code established. |
| JM Press (Barbell) | 0/4 close_grip_barbell_bench_press | 0/4 close_grip_barbell_bench_press | Retained · limitation — Preserves the broad movement; this named technique, grip, angle, stance or starting position has no exact supported code established. |
| Plate Press | 0/12 kettlebell_chest_press | 0/12 kettlebell_chest_press | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Plate Squeeze (Svend Press) | 0/12 kettlebell_chest_press | 0/12 kettlebell_chest_press | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Butterfly (Pec Deck) | 9/2 dumbbell_flye | 9/2 dumbbell_flye | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Cable Fly Crossovers | 9/0 cable_crossover | 9/0 cable_crossover | Retained — Compatible with the named movement; no stronger supported correction established. |
| Chest Fly (Band) | 9/2 dumbbell_flye | 9/2 dumbbell_flye | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Chest Fly (Dumbbell) | 9/2 dumbbell_flye | 9/2 dumbbell_flye | Retained — Compatible with the named movement; no stronger supported correction established. |
| Chest Fly (Machine) | 9/2 dumbbell_flye | 9/2 dumbbell_flye | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Chest Fly (Suspension) | 9/2 dumbbell_flye | 9/2 dumbbell_flye | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Decline Chest Fly (Dumbbell) | 9/1 decline_dumbbell_flye | 9/1 decline_dumbbell_flye | Retained — Compatible with the named movement; no stronger supported correction established. |
| Incline Chest Fly (Dumbbell) | 9/3 incline_dumbbell_flye | 9/3 incline_dumbbell_flye | Retained — Compatible with the named movement; no stronger supported correction established. |
| Low Cable Fly Crossovers | 9/0 cable_crossover | 9/0 cable_crossover | Retained · limitation — Preserves the broad movement; this named technique, grip, angle, stance or starting position has no exact supported code established. |
| Seated Chest Flys (Cable) | 9/0 cable_crossover | 9/0 cable_crossover | Retained · limitation — Preserves the broad movement; this named technique, grip, angle, stance or starting position has no exact supported code established. |
| Single Arm Cable Crossover | 9/0 cable_crossover | 9/0 cable_crossover | Retained · limitation — Preserves the broad movement; this named technique, grip, angle, stance or starting position has no exact supported code established. |
| Clap Push Ups | 22/7 clapping_push_up | 22/7 clapping_push_up | Retained — Compatible with the named movement; no stronger supported correction established. |
| Decline Push Up | 22/13 decline_push_up | 22/13 decline_push_up | Retained — Compatible with the named movement; no stronger supported correction established. |
| Diamond Push Up | 22/15 diamond_push_up | 22/15 diamond_push_up | Retained — Compatible with the named movement; no stronger supported correction established. |
| Incline Push Ups | 22/27 incline_push_up | 22/27 incline_push_up | Retained — Compatible with the named movement; no stronger supported correction established. |
| Kneeling Push Up | 22/33 kneeling_push_up | 22/33 kneeling_push_up | Retained — Compatible with the named movement; no stronger supported correction established. |
| One Arm Push Up | 22/38 one_arm_push_up | 22/38 one_arm_push_up | Retained — Compatible with the named movement; no stronger supported correction established. |
| Pike Pushup | 22/49 shoulder_push_up | 22/84 pike_push_up | Corrected — Exact pike push-up. |
| Plank Pushup | 22/77 push_up | 22/77 push_up | Retained · limitation — Preserves the broad movement; this named technique, grip, angle, stance or starting position has no exact supported code established. |
| Push Up | 22/77 push_up | 22/77 push_up | Retained — Compatible with the named movement; no stronger supported correction established. |
| Push Up (Weighted) | 22/40 weighted_push_up | 22/40 weighted_push_up | Retained — Compatible with the named movement; no stronger supported correction established. |
| Push Up - Close Grip | 22/11 close_hands_push_up | 22/11 close_hands_push_up | Retained — Compatible with the named movement; no stronger supported correction established. |
| Ring Push Up | 22/75 ring_push_up | 22/75 ring_push_up | Retained — Compatible with the named movement; no stronger supported correction established. |
| Bench Dip | 30/0 bench_dip | 30/0 bench_dip | Retained — Compatible with the named movement; no stronger supported correction established. |
| Chest Dip | 30/2 body_weight_dip | 30/2 body_weight_dip | Retained — Compatible with the named movement; no stronger supported correction established. |
| Chest Dip (Assisted) | 30/2 body_weight_dip | 30/2 body_weight_dip | Retained · limitation — Preserves the broad movement; this named technique, grip, angle, stance or starting position has no exact supported code established. |
| Chest Dip (Weighted) | 30/40 weighted_dip | 30/40 weighted_dip | Retained — Compatible with the named movement; no stronger supported correction established. |
| Pullover (Dumbbell) | 21/8 ez_bar_pullover | 21/8 ez_bar_pullover | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Pullover (Machine) | 21/8 ez_bar_pullover | 21/8 ez_bar_pullover | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Bent Over Row (Band) | 23/0 barbell_straight_leg_deadlift_to_row | 23/36 row | Corrected — Row without adding an unrelated barbell deadlift; banded row category is not supported. |
| Bent Over Row (Barbell) | 23/46 bent_over_row_with_barbell | 23/46 bent_over_row_with_barbell | Retained — Compatible with the named movement; no stronger supported correction established. |
| Bent Over Row (Dumbbell) | 23/2 dumbbell_row | 23/47 bent_over_row_with_dumbell | Corrected — Exact bent-over dumbbell row (FIT enum spelling is upstream). |
| Bent Over Row (Smith Machine) | 23/65535 GENERIC row | 23/65535 GENERIC row | Retained · generic — Existing intentional category-only mapping; no safer supported specific code established. |
| Chest Supported Incline Row (Dumbbell) | 23/2 dumbbell_row | 23/40 chest_supported_dumbbell_row | Corrected — Chest-supported dumbbell row preserves the support. |
| Dumbbell Row | 23/2 dumbbell_row | 23/2 dumbbell_row | Retained — Compatible with the named movement; no stronger supported correction established. |
| Face Pull | 23/5 face_pull | 23/5 face_pull | Retained — Compatible with the named movement; no stronger supported correction established. |
| Gorilla Row (Kettlebell) | 23/9 kettlebell_row | 23/9 kettlebell_row | Retained · limitation — Preserves the broad movement; this named technique, grip, angle, stance or starting position has no exact supported code established. |
| Inverted Row | 23/10 modified_inverted_row | 23/35 inverted_row | Corrected — Ordinary inverted row, not modified. |
| Iso-Lateral High Row (Machine) | 23/18 seated_cable_row | 23/18 seated_cable_row | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Iso-Lateral Low Row | 23/18 seated_cable_row | 23/18 seated_cable_row | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Iso-Lateral Row (Machine) | 23/2 dumbbell_row | 23/2 dumbbell_row | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Landmine Row | 23/13 one_arm_bent_over_row | 23/13 one_arm_bent_over_row | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Low Row (Suspension) | 23/26 suspended_inverted_row | 23/26 suspended_inverted_row | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Meadows Rows (Barbell) | 23/13 one_arm_bent_over_row | 23/13 one_arm_bent_over_row | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Pendlay Row (Barbell) | 23/65535 GENERIC row | 23/45 barbell_row | Corrected — Barbell row preserves known equipment and movement; no exact Pendlay code. |
| Renegade Row (Dumbbell) | 23/15 renegade_row | 23/15 renegade_row | Retained — Compatible with the named movement; no stronger supported correction established. |
| Seated Cable Row - Bar Grip | 23/18 seated_cable_row | 23/18 seated_cable_row | Retained — Compatible with the named movement; no stronger supported correction established. |
| Seated Cable Row - Bar Wide Grip | 23/33 wide_grip_seated_cable_row | 23/33 wide_grip_seated_cable_row | Retained — Compatible with the named movement; no stronger supported correction established. |
| Seated Cable Row - V Grip (Cable) | 23/32 v_grip_cable_row | 23/32 v_grip_cable_row | Retained — Compatible with the named movement; no stronger supported correction established. |
| Seated Row (Machine) | 23/18 seated_cable_row | 23/18 seated_cable_row | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Chest Supported T Bar Row | 23/28 t_bar_row | 23/28 t_bar_row | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Seal Row (Barbell) | 23/65535 GENERIC row | 23/45 barbell_row | Corrected — Barbell row preserves equipment; no exact seal-row code. |
| Seal Row (Dumbbell) | 23/2 dumbbell_row | 23/40 chest_supported_dumbbell_row | Corrected — Chest-supported dumbbell row is closer to a seal row. |
| Single Arm Cable Row | 23/20 single_arm_cable_row | 23/20 single_arm_cable_row | Retained — Compatible with the named movement; no stronger supported correction established. |
| Squat Row | 23/18 seated_cable_row | 23/18 seated_cable_row | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| T Bar Row | 23/28 t_bar_row | 23/28 t_bar_row | Retained — Compatible with the named movement; no stronger supported correction established. |
| Chin Up | 21/3 close_grip_chin_up | 21/39 chin_up | Corrected — Exact chin-up without unsupported close-grip claim. |
| Chin Up (Assisted) | 21/3 close_grip_chin_up | 21/39 chin_up | Corrected — Chin-up without unsupported close grip or band assistance; no machine-assisted code. |
| Chin Up (Weighted) | 21/4 weighted_close_grip_chin_up | 21/41 weighted_chin_up | Corrected — Exact weighted chin-up. |
| Kipping Pull Up | 21/32 kipping_pull_up | 21/32 kipping_pull_up | Retained — Compatible with the named movement; no stronger supported correction established. |
| Kneeling Pulldown (band) | 21/11 kneeling_lat_pulldown | 21/11 kneeling_lat_pulldown | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Lat Pulldown (Band) | 21/13 lat_pulldown | 21/13 lat_pulldown | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Lat Pulldown (Cable) | 21/13 lat_pulldown | 21/13 lat_pulldown | Retained — Compatible with the named movement; no stronger supported correction established. |
| Lat Pulldown (Machine) | 21/13 lat_pulldown | 21/13 lat_pulldown | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Lat Pulldown - Close Grip (Cable) | 21/5 close_grip_lat_pulldown | 21/5 close_grip_lat_pulldown | Retained — Compatible with the named movement; no stronger supported correction established. |
| Negative Pull Up | 21/38 pull_up | 21/38 pull_up | Retained · limitation — Preserves the broad movement; this named technique, grip, angle, stance or starting position has no exact supported code established. |
| Pull Up | 21/38 pull_up | 21/38 pull_up | Retained — Compatible with the named movement; no stronger supported correction established. |
| Pull Up (Assisted) | 21/0 banded_pull_ups | 21/38 pull_up | Corrected — Assisted pull-up is distinct from the explicitly banded exercise; no non-band assisted code. |
| Pull Up (Band) | 21/0 banded_pull_ups | 21/0 banded_pull_ups | Retained · limitation — Preserves the broad movement; this named technique, grip, angle, stance or starting position has no exact supported code established. |
| Pull Up (Weighted) | 21/24 weighted_pull_up | 21/24 weighted_pull_up | Retained — Compatible with the named movement; no stronger supported correction established. |
| Reverse Grip Lat Pulldown (Cable) | 21/18 reverse_grip_pulldown | 21/18 reverse_grip_pulldown | Retained — Compatible with the named movement; no stronger supported correction established. |
| Ring Pull Up | 21/38 pull_up | 21/38 pull_up | Retained · limitation — Preserves the broad movement; this named technique, grip, angle, stance or starting position has no exact supported code established. |
| Rope Straight Arm Pulldown | 21/20 straight_arm_pulldown | 21/20 straight_arm_pulldown | Retained — Compatible with the named movement; no stronger supported correction established. |
| Scapular Pull Ups | 21/38 pull_up | 21/38 pull_up | Retained · limitation — Preserves the broad movement; this named technique, grip, angle, stance or starting position has no exact supported code established. |
| Single Arm Lat Pulldown | 21/13 lat_pulldown | 21/13 lat_pulldown | Retained · limitation — Preserves the broad movement; this named technique, grip, angle, stance or starting position has no exact supported code established. |
| Sternum Pull up (Gironda) | 21/38 pull_up | 21/38 pull_up | Retained · limitation — Preserves the broad movement; this named technique, grip, angle, stance or starting position has no exact supported code established. |
| Straight Arm Lat Pulldown (Cable) | 21/20 straight_arm_pulldown | 21/20 straight_arm_pulldown | Retained — Compatible with the named movement; no stronger supported correction established. |
| Vertical Traction (Machine) | 21/13 lat_pulldown | 21/13 lat_pulldown | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Wide Pull Up | 21/26 wide_grip_pull_up | 21/26 wide_grip_pull_up | Retained — Compatible with the named movement; no stronger supported correction established. |
| Back Extension (Hyperextension) | 13/25 spine_extension | 13/25 spine_extension | Retained · limitation — Preserves the broad movement; this named technique, grip, angle, stance or starting position has no exact supported code established. |
| Back Extension (Machine) | 13/25 spine_extension | 13/25 spine_extension | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Back Extension (Weighted Hyperextension) | 13/26 weighted_spine_extension | 13/26 weighted_spine_extension | Retained — Compatible with the named movement; no stronger supported correction established. |
| Reverse Hyperextension | 13/4 bent_knee_reverse_hyperextension | 13/4 bent_knee_reverse_hyperextension | Retained · limitation — Preserves the broad movement; this named technique, grip, angle, stance or starting position has no exact supported code established. |
| Arnold Press (Dumbbell) | 24/1 arnold_press | 24/1 arnold_press | Retained — Compatible with the named movement; no stronger supported correction established. |
| Kettlebell Shoulder Press | 24/15 overhead_dumbbell_press | 24/15 overhead_dumbbell_press | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Overhead Press (Barbell) | 24/14 overhead_barbell_press | 24/14 overhead_barbell_press | Retained — Compatible with the named movement; no stronger supported correction established. |
| Overhead Press (Dumbbell) | 24/15 overhead_dumbbell_press | 24/15 overhead_dumbbell_press | Retained — Compatible with the named movement; no stronger supported correction established. |
| Overhead Press (Smith Machine) | 24/20 smith_machine_overhead_press | 24/20 smith_machine_overhead_press | Retained — Compatible with the named movement; no stronger supported correction established. |
| Push Press | 24/3 barbell_push_press | 24/3 barbell_push_press | Retained — Compatible with the named movement; no stronger supported correction established. |
| Seated Overhead Press (Barbell) | 24/16 seated_barbell_shoulder_press | 24/16 seated_barbell_shoulder_press | Retained — Compatible with the named movement; no stronger supported correction established. |
| Seated Overhead Press (Dumbbell) | 24/17 seated_dumbbell_shoulder_press | 24/17 seated_dumbbell_shoulder_press | Retained — Compatible with the named movement; no stronger supported correction established. |
| Seated Shoulder Press (Machine) | 24/20 smith_machine_overhead_press | 24/20 smith_machine_overhead_press | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Shoulder Press (Dumbbell) | 24/15 overhead_dumbbell_press | 24/24 dumbbell_shoulder_press | Corrected — Exact dumbbell shoulder press. |
| Shoulder Press (Machine Plates) | 24/20 smith_machine_overhead_press | 24/20 smith_machine_overhead_press | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Single Arm Landmine Press (Barbell) | 24/18 single_arm_dumbbell_shoulder_press | 24/18 single_arm_dumbbell_shoulder_press | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Standing Military Press (Barbell) | 24/14 overhead_barbell_press | 24/25 military_press | Corrected — Exact military press. |
| Around The World | 14/32 arm_circles | 14/32 arm_circles | Retained · limitation — Preserves the broad movement; this named technique, grip, angle, stance or starting position has no exact supported code established. |
| Chest Supported Y Raise (Dumbbell) | 14/10 front_raise | 25/21 weighted_incline_y_raise | Corrected — Weighted Y raise, closer than front raise; chest-supported inclination is an approximation. |
| Standing Y Raise (Cable) | 14/10 front_raise | 14/4 cable_diagonal_raise | Corrected — Cable diagonal raise preserves cable and Y-direction rather than a straight front raise. |
| Front Raise (Band) | 14/10 front_raise | 14/10 front_raise | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Front Raise (Barbell) | 14/10 front_raise | 14/10 front_raise | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Front Raise (Cable) | 14/5 cable_front_raise | 14/5 cable_front_raise | Retained — Compatible with the named movement; no stronger supported correction established. |
| Front Raise (Dumbbell) | 14/10 front_raise | 24/28 dumbbell_front_raise | Corrected — Exact dumbbell front raise. |
| Front Raise (Suspension) | 14/10 front_raise | 14/10 front_raise | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Lateral Raise (Band) | 14/11 leaning_dumbbell_lateral_raise | 14/34 dumbbell_lateral_raise | Corrected — Plain lateral raise without a leaning posture; FIT has no band variant. |
| Lateral Raise (Cable) | 14/14 one_arm_cable_lateral_raise | 14/14 one_arm_cable_lateral_raise | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Lateral Raise (Dumbbell) | 14/11 leaning_dumbbell_lateral_raise | 14/34 dumbbell_lateral_raise | Corrected — Exact dumbbell lateral raise, without a leaning variant. |
| Lateral Raise (Machine) | 14/24 seated_lateral_raise | 14/24 seated_lateral_raise | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Overhead Plate Raise | 14/16 plate_raises | 14/16 plate_raises | Retained · limitation — Preserves the broad movement; this named technique, grip, angle, stance or starting position has no exact supported code established. |
| Plate Front Raise | 14/16 plate_raises | 24/23 weight_plate_front_raise | Corrected — Exact weight-plate front raise. |
| Seated Lateral Raise (Dumbbell) | 14/24 seated_lateral_raise | 14/24 seated_lateral_raise | Retained — Compatible with the named movement; no stronger supported correction established. |
| Single Arm Lateral Raise (Cable) | 14/14 one_arm_cable_lateral_raise | 14/14 one_arm_cable_lateral_raise | Retained — Compatible with the named movement; no stronger supported correction established. |
| Muscle Up | 14/13 muscle_up | 14/13 muscle_up | Retained — Compatible with the named movement; no stronger supported correction established. |
| Ring Dips | 14/17 ring_dip | 14/17 ring_dip | Retained — Compatible with the named movement; no stronger supported correction established. |
| Chest Supported Reverse Fly (Dumbbell) | 9/5 kneeling_rear_flye | 9/10 face_down_incline_reverse_flye | Corrected — Face-down reverse fly is closer to chest-supported reverse fly; bench inclination is not guaranteed. |
| Rear Delt Reverse Fly (Cable) | 9/6 single_arm_standing_cable_reverse_flye | 9/6 single_arm_standing_cable_reverse_flye | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Rear Delt Reverse Fly (Dumbbell) | 9/5 kneeling_rear_flye | 9/5 kneeling_rear_flye | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Rear Delt Reverse Fly (Machine) | 9/5 kneeling_rear_flye | 9/5 kneeling_rear_flye | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Rear Deltoid | 9/5 kneeling_rear_flye | 9/5 kneeling_rear_flye | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Reverse Fly Single Arm (Cable) | 9/6 single_arm_standing_cable_reverse_flye | 9/6 single_arm_standing_cable_reverse_flye | Retained — Compatible with the named movement; no stronger supported correction established. |
| Band Pullaparts | 9/5 kneeling_rear_flye | 9/5 kneeling_rear_flye | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Shoulder Extension | 25/3 bent_arm_lateral_raise_and_external_rotation | 25/65535 GENERIC shoulder_stability | Corrected — Generic shoulder stability rather than claiming external rotation/lateral raise; no exact extension in the supported categories. |
| Shoulder Taps | 25/3 bent_arm_lateral_raise_and_external_rotation | 19/94 straight_arm_plank_with_shoulder_touch | Corrected — Straight-arm plank with shoulder touch preserves static plank and taps. |
| Shrug (Barbell) | 26/1 barbell_shrug | 26/1 barbell_shrug | Retained — Compatible with the named movement; no stronger supported correction established. |
| Shrug (Cable) | 26/5 dumbbell_shrug | 26/5 dumbbell_shrug | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Shrug (Dumbbell) | 26/5 dumbbell_shrug | 26/5 dumbbell_shrug | Retained — Compatible with the named movement; no stronger supported correction established. |
| Shrug (Machine) | 26/5 dumbbell_shrug | 26/5 dumbbell_shrug | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Shrug (Smith Machine) | 26/1 barbell_shrug | 26/1 barbell_shrug | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Upright Row (Barbell) | 26/2 barbell_upright_row | 26/2 barbell_upright_row | Retained — Compatible with the named movement; no stronger supported correction established. |
| Upright Row (Cable) | 26/6 dumbbell_upright_row | 26/24 upright_row | Corrected — Upright row without inventing dumbbell equipment. |
| Upright Row (Dumbbell) | 26/6 dumbbell_upright_row | 26/6 dumbbell_upright_row | Retained — Compatible with the named movement; no stronger supported correction established. |
| Jump Shrug | 26/0 barbell_jump_shrug | 26/0 barbell_jump_shrug | Retained · limitation — Preserves the broad movement; this named technique, grip, angle, stance or starting position has no exact supported code established. |
| 21s Bicep Curl | 7/3 barbell_biceps_curl | 7/3 barbell_biceps_curl | Retained · limitation — Preserves the broad movement; this named technique, grip, angle, stance or starting position has no exact supported code established. |
| Behind the Back Bicep Wrist Curl (Barbell) | 7/4 barbell_reverse_wrist_curl | 7/5 barbell_wrist_curl | Corrected — Barbell wrist flexion rather than reverse wrist curl; behind-back placement has no exact flexion code. |
| Behind the Back Curl (Cable) | 7/7 behind_the_back_one_arm_cable_curl | 7/7 behind_the_back_one_arm_cable_curl | Retained — Compatible with the named movement; no stronger supported correction established. |
| Bicep Curl (Barbell) | 7/3 barbell_biceps_curl | 7/3 barbell_biceps_curl | Retained — Compatible with the named movement; no stronger supported correction established. |
| Bicep Curl (Cable) | 7/8 cable_biceps_curl | 7/8 cable_biceps_curl | Retained — Compatible with the named movement; no stronger supported correction established. |
| Bicep Curl (Dumbbell) | 7/37 standing_dumbbell_biceps_curl | 7/46 dumbbell_biceps_curl | Corrected — Exact dumbbell biceps curl without assuming standing. |
| Bicep Curl (Machine) | 7/8 cable_biceps_curl | 7/8 cable_biceps_curl | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Bicep Curl (Suspension) | 7/37 standing_dumbbell_biceps_curl | 7/37 standing_dumbbell_biceps_curl | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Concentration Curl | 7/37 standing_dumbbell_biceps_curl | 7/44 one_arm_concentration_curl | Corrected — Exact one-arm concentration curl. |
| Cross Body Hammer Curl | 7/12 cross_body_dumbbell_hammer_curl | 7/12 cross_body_dumbbell_hammer_curl | Retained — Compatible with the named movement; no stronger supported correction established. |
| Drag Curl | 7/3 barbell_biceps_curl | 7/3 barbell_biceps_curl | Retained · limitation — Preserves the broad movement; this named technique, grip, angle, stance or starting position has no exact supported code established. |
| EZ Bar Biceps Curl | 7/19 ez_bar_preacher_curl | 7/38 standing_ez_bar_biceps_curl | Corrected — EZ-bar curl rather than a preacher curl; standing is the conventional approximation. |
| Hammer Curl (Band) | 7/16 dumbbell_hammer_curl | 7/16 dumbbell_hammer_curl | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Hammer Curl (Cable) | 7/9 cable_hammer_curl | 7/9 cable_hammer_curl | Retained — Compatible with the named movement; no stronger supported correction established. |
| Hammer Curl (Dumbbell) | 7/16 dumbbell_hammer_curl | 7/16 dumbbell_hammer_curl | Retained — Compatible with the named movement; no stronger supported correction established. |
| Behind the Back Wrist Curl (Barbell) | 7/18 dumbbell_wrist_curl | 7/5 barbell_wrist_curl | Corrected — Barbell wrist curl rather than dumbbell wrist curl. |
| Reverse Wrist Curl (Dumbbell) | 7/17 dumbbell_reverse_wrist_curl | 7/17 dumbbell_reverse_wrist_curl | Retained — Compatible with the named movement; no stronger supported correction established. |
| Seated Wrist Curl (Barbell) | 7/18 dumbbell_wrist_curl | 7/5 barbell_wrist_curl | Corrected — Barbell wrist curl rather than dumbbell wrist curl. |
| Seated Incline Hammer Curl (Dumbbell) | 7/16 dumbbell_hammer_curl | 7/16 dumbbell_hammer_curl | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Kettlebell Curl | 7/24 kettlebell_biceps_curl | 7/24 kettlebell_biceps_curl | Retained — Compatible with the named movement; no stronger supported correction established. |
| Overhead Curl (Cable) | 7/8 cable_biceps_curl | 7/8 cable_biceps_curl | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Pinwheel Curl (Dumbbell) | 7/12 cross_body_dumbbell_hammer_curl | 7/12 cross_body_dumbbell_hammer_curl | Retained — Compatible with the named movement; no stronger supported correction established. |
| Plate Curl | 7/27 plate_pinch_curl | 7/27 plate_pinch_curl | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Preacher Curl (Barbell) | 7/19 ez_bar_preacher_curl | 7/19 ez_bar_preacher_curl | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Preacher Curl (Dumbbell) | 7/26 one_arm_preacher_curl | 7/26 one_arm_preacher_curl | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Preacher Curl (Machine) | 7/28 preacher_curl_with_cable | 7/28 preacher_curl_with_cable | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Reverse Curl (Barbell) | 7/31 reverse_grip_barbell_biceps_curl | 7/31 reverse_grip_barbell_biceps_curl | Retained — Compatible with the named movement; no stronger supported correction established. |
| Reverse Curl (Cable) | 7/31 reverse_grip_barbell_biceps_curl | 7/31 reverse_grip_barbell_biceps_curl | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Reverse Curl (Dumbbell) | 7/31 reverse_grip_barbell_biceps_curl | 7/31 reverse_grip_barbell_biceps_curl | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Reverse EZ-Bar Curl | 7/29 reverse_ez_bar_curl | 7/29 reverse_ez_bar_curl | Retained — Compatible with the named movement; no stronger supported correction established. |
| Reverse Grip Concentration Curl | 7/31 reverse_grip_barbell_biceps_curl | 7/31 reverse_grip_barbell_biceps_curl | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Rope Cable Curl | 7/8 cable_biceps_curl | 7/8 cable_biceps_curl | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Seated Incline Curl (Dumbbell) | 7/22 incline_dumbbell_biceps_curl | 7/22 incline_dumbbell_biceps_curl | Retained — Compatible with the named movement; no stronger supported correction established. |
| Seated Palms Up Wrist Curl | 7/5 barbell_wrist_curl | 7/5 barbell_wrist_curl | Retained — Compatible with the named movement; no stronger supported correction established. |
| Seated Wrist Extension (Barbell) | 7/4 barbell_reverse_wrist_curl | 7/4 barbell_reverse_wrist_curl | Retained — Compatible with the named movement; no stronger supported correction established. |
| Single Arm Curl (Cable) | 7/7 behind_the_back_one_arm_cable_curl | 7/8 cable_biceps_curl | Corrected — Cable biceps curl without assuming a behind-the-back variant. |
| Spider Curl (Barbell) | 7/3 barbell_biceps_curl | 7/3 barbell_biceps_curl | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Spider Curl (Dumbbell) | 7/37 standing_dumbbell_biceps_curl | 7/46 dumbbell_biceps_curl | Corrected — A spider curl is not standing; FIT has no prone variant. |
| Waiter Curl (Dumbbell) | 7/37 standing_dumbbell_biceps_curl | 7/37 standing_dumbbell_biceps_curl | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Wrist Roller | 7/18 dumbbell_wrist_curl | 7/18 dumbbell_wrist_curl | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Zottman Curl (Dumbbell) | 7/42 twisting_standing_dumbbell_biceps_curl | 7/45 standing_zottman_biceps_curl | Corrected — Exact Zottman curl. |
| Floor Triceps Dip | 30/0 bench_dip | 30/0 bench_dip | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| One-Arm Cable Cross Body Triceps Extension | 30/3 cable_kickback | 30/3 cable_kickback | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Overhead Triceps Extension (Cable) | 30/5 cable_overhead_triceps_extension | 30/5 cable_overhead_triceps_extension | Retained — Compatible with the named movement; no stronger supported correction established. |
| Seated Dip Machine | 30/2 body_weight_dip | 30/42 triceps_press | Corrected — Triceps press rather than a bodyweight dip; no seated dip machine code. |
| Seated Triceps Press | 30/20 seated_barbell_overhead_triceps_extension | 30/42 triceps_press | Corrected — Triceps press without inventing overhead barbell equipment. |
| Single Arm Tricep Extension (Dumbbell) | 30/24 single_arm_dumbbell_overhead_triceps_extension | 30/24 single_arm_dumbbell_overhead_triceps_extension | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Single Arm Triceps Pushdown (Cable) | 30/39 triceps_pressdown | 30/39 triceps_pressdown | Retained — Compatible with the named movement; no stronger supported correction established. |
| Skullcrusher (Barbell) | 30/13 lying_ez_bar_triceps_extension | 30/13 lying_ez_bar_triceps_extension | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Skullcrusher (Dumbbell) | 30/7 dumbbell_lying_triceps_extension | 30/7 dumbbell_lying_triceps_extension | Retained — Compatible with the named movement; no stronger supported correction established. |
| Triceps Dip | 30/2 body_weight_dip | 30/2 body_weight_dip | Retained — Compatible with the named movement; no stronger supported correction established. |
| Triceps Dip (Assisted) | 30/2 body_weight_dip | 30/2 body_weight_dip | Retained · limitation — Preserves the broad movement; this named technique, grip, angle, stance or starting position has no exact supported code established. |
| Triceps Dip (Weighted) | 30/40 weighted_dip | 30/40 weighted_dip | Retained — Compatible with the named movement; no stronger supported correction established. |
| Triceps Extension (Barbell) | 30/8 ez_bar_overhead_triceps_extension | 30/8 ez_bar_overhead_triceps_extension | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Triceps Extension (Cable) | 30/5 cable_overhead_triceps_extension | 30/5 cable_overhead_triceps_extension | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Triceps Extension (Dumbbell) | 30/15 overhead_dumbbell_triceps_extension | 30/15 overhead_dumbbell_triceps_extension | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Triceps Extension (Machine) | 30/5 cable_overhead_triceps_extension | 30/5 cable_overhead_triceps_extension | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Triceps Extension (Suspension) | 30/5 cable_overhead_triceps_extension | 30/5 cable_overhead_triceps_extension | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Triceps Kickback (Cable) | 30/3 cable_kickback | 30/3 cable_kickback | Retained — Compatible with the named movement; no stronger supported correction established. |
| Triceps Kickback (Dumbbell) | 30/6 dumbbell_kickback | 30/6 dumbbell_kickback | Retained — Compatible with the named movement; no stronger supported correction established. |
| Triceps Pressdown | 30/39 triceps_pressdown | 30/39 triceps_pressdown | Retained — Compatible with the named movement; no stronger supported correction established. |
| Triceps Pushdown | 30/39 triceps_pressdown | 30/39 triceps_pressdown | Retained — Compatible with the named movement; no stronger supported correction established. |
| Reverse Grip Triceps Pushdown | 30/39 triceps_pressdown | 30/18 reverse_grip_triceps_pressdown | Corrected — Exact reverse-grip triceps pressdown. |
| Triceps Rope Pushdown | 30/19 rope_pressdown | 30/19 rope_pressdown | Retained — Compatible with the named movement; no stronger supported correction established. |
| Wide-Elbow Triceps Press (Dumbbell) | 30/15 overhead_dumbbell_triceps_extension | 30/15 overhead_dumbbell_triceps_extension | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Assisted Pistol Squats | 28/47 pistol_squat | 28/47 pistol_squat | Retained · limitation — Preserves the broad movement; this named technique, grip, angle, stance or starting position has no exact supported code established. |
| Belt Squat (Machine) | 28/61 squat | 28/62 weighted_squat | Corrected — Weighted squat preserves the resistance of a belt squat; no belt-specific code. |
| Box Squat (Barbell) | 28/7 barbell_box_squat | 28/7 barbell_box_squat | Retained — Compatible with the named movement; no stronger supported correction established. |
| Front Squat | 28/8 barbell_front_squat | 28/8 barbell_front_squat | Retained — Compatible with the named movement; no stronger supported correction established. |
| Full Squat | 28/6 barbell_back_squat | 28/6 barbell_back_squat | Retained · limitation — Preserves the broad movement; this named technique, grip, angle, stance or starting position has no exact supported code established. |
| Goblet Squat | 28/37 goblet_squat | 28/37 goblet_squat | Retained — Compatible with the named movement; no stronger supported correction established. |
| Hack Squat | 28/9 barbell_hack_squat | 28/9 barbell_hack_squat | Retained · limitation — Preserves the broad movement; this named technique, grip, angle, stance or starting position has no exact supported code established. |
| Hack Squat (Machine) | 28/9 barbell_hack_squat | 28/9 barbell_hack_squat | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Kettlebell Goblet Squat | 28/37 goblet_squat | 28/37 goblet_squat | Retained — Compatible with the named movement; no stronger supported correction established. |
| Landmine Squat and Press | 28/79 thrusters | 28/79 thrusters | Retained · limitation — Preserves the broad movement; this named technique, grip, angle, stance or starting position has no exact supported code established. |
| Lateral Squat | 28/61 squat | 28/61 squat | Retained · limitation — Preserves the broad movement; this named technique, grip, angle, stance or starting position has no exact supported code established. |
| Leg Press (Machine) | 28/0 leg_press | 28/0 leg_press | Retained — Compatible with the named movement; no stronger supported correction established. |
| Leg Press Horizontal (Machine) | 28/0 leg_press | 28/0 leg_press | Retained — Compatible with the named movement; no stronger supported correction established. |
| Overhead Squat | 28/44 overhead_squat | 28/44 overhead_squat | Retained — Compatible with the named movement; no stronger supported correction established. |
| Pause Squat (Barbell) | 28/6 barbell_back_squat | 28/6 barbell_back_squat | Retained — Compatible with the named movement; no stronger supported correction established. |
| Pendulum Squat (Machine) | 28/61 squat | 28/61 squat | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Pistol Squat | 28/47 pistol_squat | 28/47 pistol_squat | Retained — Compatible with the named movement; no stronger supported correction established. |
| Single Leg Press (Machine) | 28/0 leg_press | 28/0 leg_press | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Sissy Squat (Weighted) | 28/62 weighted_squat | 28/62 weighted_squat | Retained · limitation — Preserves the broad movement; this named technique, grip, angle, stance or starting position has no exact supported code established. |
| Squat (Band) | 28/61 squat | 28/63 squats_with_band | Corrected — Exact squats with band. |
| Squat (Barbell) | 28/6 barbell_back_squat | 28/6 barbell_back_squat | Retained — Compatible with the named movement; no stronger supported correction established. |
| Squat (Bodyweight) | 28/61 squat | 28/61 squat | Retained — Compatible with the named movement; no stronger supported correction established. |
| Squat (Dumbbell) | 28/29 dumbbell_squat | 28/29 dumbbell_squat | Retained — Compatible with the named movement; no stronger supported correction established. |
| Squat (Machine) | 28/61 squat | 28/62 weighted_squat | Corrected — Weighted squat preserves machine resistance without inventing free weights. |
| Squat (Smith Machine) | 28/6 barbell_back_squat | 28/6 barbell_back_squat | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Squat (Suspension) | 28/61 squat | 28/61 squat | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Sumo Squat | 28/69 sumo_squat | 28/69 sumo_squat | Retained — Compatible with the named movement; no stronger supported correction established. |
| Sumo Squat (Barbell) | 28/69 sumo_squat | 28/69 sumo_squat | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Sumo Squat (Dumbbell) | 28/69 sumo_squat | 28/69 sumo_squat | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Sumo Squat (Kettlebell) | 28/69 sumo_squat | 28/69 sumo_squat | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Thruster (Barbell) | 28/79 thrusters | 28/79 thrusters | Retained — Compatible with the named movement; no stronger supported correction established. |
| Thruster (Kettlebell) | 28/79 thrusters | 28/79 thrusters | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Wall Ball | 28/83 wall_ball | 28/83 wall_ball | Retained — Compatible with the named movement; no stronger supported correction established. |
| Wall Sit | 28/20 body_weight_wall_squat | 28/20 body_weight_wall_squat | Retained — Compatible with the named movement; no stronger supported correction established. |
| Zercher Squat | 28/86 zercher_squat | 28/86 zercher_squat | Retained — Compatible with the named movement; no stronger supported correction established. |
| Dumbbell Step Up | 28/32 dumbbell_step_up | 28/32 dumbbell_step_up | Retained — Compatible with the named movement; no stronger supported correction established. |
| Step Up | 28/66 step_up | 28/66 step_up | Retained — Compatible with the named movement; no stronger supported correction established. |
| Stair Machine (Floors) | 2/65535 GENERIC cardio | 2/65535 GENERIC cardio | Retained · generic — Existing intentional category-only mapping; no safer supported specific code established. |
| Stair Machine (Steps) | 2/65535 GENERIC cardio | 2/65535 GENERIC cardio | Retained · generic — Existing intentional category-only mapping; no safer supported specific code established. |
| Bulgarian Split Squat | 17/7 barbell_bulgarian_split_squat | 17/7 barbell_bulgarian_split_squat | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Bulgarian Split Squat (Barbell) | 17/7 barbell_bulgarian_split_squat | 17/7 barbell_bulgarian_split_squat | Retained — Compatible with the named movement; no stronger supported correction established. |
| Bulgarian Split Squat (Dumbbell) | 17/18 dumbbell_bulgarian_split_squat | 17/18 dumbbell_bulgarian_split_squat | Retained — Compatible with the named movement; no stronger supported correction established. |
| Curtsy Lunge (Dumbbell) | 17/21 dumbbell_lunge | 17/87 weighted_curtsy_lunge | Corrected — Weighted curtsy lunge preserves direction and external resistance. |
| Jumping Lunge | 20/0 alternating_jump_lunge | 20/0 alternating_jump_lunge | Retained — Compatible with the named movement; no stronger supported correction established. |
| Lateral Lunge | 17/32 lunge | 17/61 side_lunge | Corrected — Exact side lunge; the standard title does not specify weight. |
| Lunge | 17/32 lunge | 17/32 lunge | Retained — Compatible with the named movement; no stronger supported correction established. |
| Lunge (Barbell) | 17/10 barbell_lunge | 17/10 barbell_lunge | Retained — Compatible with the named movement; no stronger supported correction established. |
| Lunge (Dumbbell) | 17/21 dumbbell_lunge | 17/21 dumbbell_lunge | Retained — Compatible with the named movement; no stronger supported correction established. |
| Overhead Dumbbell Lunge | 17/40 overhead_dumbbell_reverse_lunge | 17/83 overhead_dumbbell_lunge | Corrected — Exact overhead dumbbell lunge, not necessarily reverse. |
| Reverse Lunge | 17/32 lunge | 17/32 lunge | Retained · limitation — Preserves the broad movement; this named technique, grip, angle, stance or starting position has no exact supported code established. |
| Reverse Lunge (Barbell) | 17/11 barbell_reverse_lunge | 17/11 barbell_reverse_lunge | Retained — Compatible with the named movement; no stronger supported correction established. |
| Reverse Lunge (Dumbbell) | 17/21 dumbbell_lunge | 17/82 dumbbell_reverse_lunge | Corrected — Exact dumbbell reverse lunge. |
| Split Squat (Dumbbell) | 17/28 gunslinger_lunge | 28/28 dumbbell_split_squat | Corrected — Exact dumbbell split squat rather than gunslinger lunge. |
| Walking Lunge | 17/78 walking_lunge | 17/78 walking_lunge | Retained — Compatible with the named movement; no stronger supported correction established. |
| Walking Lunge (Dumbbell) | 17/77 walking_dumbbell_lunge | 17/77 walking_dumbbell_lunge | Retained — Compatible with the named movement; no stronger supported correction established. |
| Walking Lunge (Sandbag) | 17/79 weighted_walking_lunge | 17/79 weighted_walking_lunge | Retained — Compatible with the named movement; no stronger supported correction established. |
| Deadlift (Band) | 8/0 barbell_deadlift | 8/0 barbell_deadlift | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Deadlift (Barbell) | 8/0 barbell_deadlift | 8/0 barbell_deadlift | Retained — Compatible with the named movement; no stronger supported correction established. |
| Deadlift (Dumbbell) | 8/2 dumbbell_deadlift | 8/2 dumbbell_deadlift | Retained — Compatible with the named movement; no stronger supported correction established. |
| Deadlift (Smith Machine) | 8/0 barbell_deadlift | 8/0 barbell_deadlift | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Deadlift (Trap bar) | 8/17 trap_bar_deadlift | 8/17 trap_bar_deadlift | Retained — Compatible with the named movement; no stronger supported correction established. |
| Deadlift High Pull | 8/16 sumo_deadlift_high_pull | 8/16 sumo_deadlift_high_pull | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Rack Pull | 8/7 rack_pull | 8/7 rack_pull | Retained — Compatible with the named movement; no stronger supported correction established. |
| Romanian Deadlift (Barbell) | 8/1 barbell_straight_leg_deadlift | 8/23 romanian_deadlift | Corrected — Romanian deadlift rather than a straight-leg deadlift; equipment not represented. |
| Romanian Deadlift (Smith Machine) | 8/23 romanian_deadlift | 8/23 romanian_deadlift | Retained — Compatible with the named movement; no stronger supported correction established. |
| Romanian Deadlift (Dumbbell) | 8/4 dumbbell_straight_leg_deadlift | 8/23 romanian_deadlift | Corrected — Romanian deadlift rather than straight-leg deadlift; dumbbells not represented. |
| Single Leg Romanian Deadlift (Barbell) | 8/10 single_leg_barbell_deadlift | 8/10 single_leg_barbell_deadlift | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Single Leg Romanian Deadlift (Dumbbell) | 8/14 single_leg_romanian_deadlift_with_dumbbell | 8/14 single_leg_romanian_deadlift_with_dumbbell | Retained — Compatible with the named movement; no stronger supported correction established. |
| Straight Leg Deadlift | 8/1 barbell_straight_leg_deadlift | 8/25 straight_leg_deadlift | Corrected — Exact straight-leg deadlift without assuming a barbell. |
| Sumo Deadlift | 8/15 sumo_deadlift | 8/15 sumo_deadlift | Retained — Compatible with the named movement; no stronger supported correction established. |
| Good Morning (Barbell) | 15/2 good_morning | 15/2 good_morning | Retained — Compatible with the named movement; no stronger supported correction established. |
| Lying Leg Curl (Machine) | 15/0 leg_curl | 15/1 weighted_leg_curl | Corrected — Weighted leg curl preserves machine resistance. |
| Nordic Hamstrings Curls | 15/0 leg_curl | 15/0 leg_curl | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Seated Leg Curl (Machine) | 15/0 leg_curl | 15/1 weighted_leg_curl | Corrected — Weighted leg curl preserves machine resistance. |
| Standing Leg Curls | 15/0 leg_curl | 15/0 leg_curl | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Leg Extension (Machine) | 6/33 leg_extensions | 6/33 leg_extensions | Retained · limitation — Knee-extension label is in the FIT CRUNCH category; no verified quadriceps-machine enum in the supported categories. Preserve and document the limitation rather than map to an unrelated movement. |
| Single Leg Extensions | 6/33 leg_extensions | 6/33 leg_extensions | Retained · limitation — Knee-extension label is in the FIT CRUNCH category; no verified quadriceps-machine enum in the supported categories. Preserve and document the limitation rather than map to an unrelated movement. |
| Calf Extension (Machine) | 1/18 standing_calf_raise | 1/18 standing_calf_raise | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Calf Press (Machine) | 1/18 standing_calf_raise | 1/18 standing_calf_raise | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Seated Calf Raise | 1/6 seated_calf_raise | 1/6 seated_calf_raise | Retained · limitation — Standard name does not specify resistance; do not assume weighted variant. |
| Single Leg Standing Calf Raise | 1/15 single_leg_standing_calf_raise | 1/15 single_leg_standing_calf_raise | Retained · limitation — Preserves the broad movement; this named technique, grip, angle, stance or starting position has no exact supported code established. |
| Single Leg Standing Calf Raise (Barbell) | 1/15 single_leg_standing_calf_raise | 1/15 single_leg_standing_calf_raise | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Single Leg Standing Calf Raise (Dumbbell) | 1/16 single_leg_standing_dumbbell_calf_raise | 1/16 single_leg_standing_dumbbell_calf_raise | Retained — Compatible with the named movement; no stronger supported correction established. |
| Single Leg Standing Calf Raise (Machine) | 1/15 single_leg_standing_calf_raise | 1/15 single_leg_standing_calf_raise | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Standing Calf Raise | 1/18 standing_calf_raise | 1/18 standing_calf_raise | Retained · limitation — Preserves the broad movement; this named technique, grip, angle, stance or starting position has no exact supported code established. |
| Standing Calf Raise (Barbell) | 1/17 standing_barbell_calf_raise | 1/17 standing_barbell_calf_raise | Retained — Compatible with the named movement; no stronger supported correction established. |
| Standing Calf Raise (Dumbbell) | 1/20 standing_dumbbell_calf_raise | 1/20 standing_dumbbell_calf_raise | Retained — Compatible with the named movement; no stronger supported correction established. |
| Standing Calf Raise (Machine) | 1/18 standing_calf_raise | 1/19 weighted_standing_calf_raise | Corrected — Weighted standing calf raise preserves machine resistance. |
| Standing Calf Raise (Smith) | 1/17 standing_barbell_calf_raise | 1/17 standing_barbell_calf_raise | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Frog Pumps (Dumbbell) | 10/11 hip_raise | 10/12 weighted_hip_raise | Corrected — Weighted hip raise preserves external dumbbell load; no frog-pump code. |
| Glute Bridge | 10/11 hip_raise | 10/11 hip_raise | Retained — Compatible with the named movement; no stronger supported correction established. |
| Glute Ham Raise | 10/11 hip_raise | 15/0 leg_curl | Corrected — Leg curl is closer to glute-ham raise knee flexion than hip bridge; no exact code. |
| Hip Thrust | 10/0 barbell_hip_thrust_on_floor | 10/11 hip_raise | Corrected — Hip raise preserves hip extension without assuming a barbell or floor setup. |
| Hip Thrust (Barbell) | 10/1 barbell_hip_thrust_with_bench | 10/1 barbell_hip_thrust_with_bench | Retained — Compatible with the named movement; no stronger supported correction established. |
| Hip Thrust (Machine) | 10/1 barbell_hip_thrust_with_bench | 10/1 barbell_hip_thrust_with_bench | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Hip Thrust (Smith Machine) | 10/1 barbell_hip_thrust_with_bench | 10/1 barbell_hip_thrust_with_bench | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Glute Bridge (Barbell) | 10/12 weighted_hip_raise | 10/12 weighted_hip_raise | Retained — Compatible with the named movement; no stronger supported correction established. |
| Hip Thrust (Dumbbell) | 10/1 barbell_hip_thrust_with_bench | 10/12 weighted_hip_raise | Corrected — Weighted hip raise avoids inventing barbell equipment for dumbbell hip thrust. |
| Partial Glute Bridge (Barbell) | 10/0 barbell_hip_thrust_on_floor | 10/0 barbell_hip_thrust_on_floor | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Single Leg Glute Bridge | 10/30 single_leg_hip_raise | 10/30 single_leg_hip_raise | Retained — Compatible with the named movement; no stronger supported correction established. |
| Single Leg Hip Thrust | 10/30 single_leg_hip_raise | 10/30 single_leg_hip_raise | Retained · limitation — Preserves the broad movement; this named technique, grip, angle, stance or starting position has no exact supported code established. |
| Single Leg Hip Thrust (Dumbbell) | 10/30 single_leg_hip_raise | 10/31 weighted_single_leg_hip_raise | Corrected — Weighted single-leg hip raise preserves specified load. |
| Clamshell | 10/44 clams | 10/44 clams | Retained — Compatible with the named movement; no stronger supported correction established. |
| Fire Hydrants | 11/5 fire_hydrant_kicks | 11/5 fire_hydrant_kicks | Retained — Compatible with the named movement; no stronger supported correction established. |
| Glute Kickback (Machine) | 11/17 quadruped_hip_extension | 11/17 quadruped_hip_extension | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Glute Kickback on Floor | 11/17 quadruped_hip_extension | 11/17 quadruped_hip_extension | Retained · limitation — Preserves the broad movement; this named technique, grip, angle, stance or starting position has no exact supported code established. |
| Hip Abduction (Machine) | 11/29 weighted_standing_hip_abduction | 11/29 weighted_standing_hip_abduction | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Hip Abduction (Cable) | 11/27 standing_cable_hip_abduction | 11/27 standing_cable_hip_abduction | Retained — Compatible with the named movement; no stronger supported correction established. |
| Hip Adduction (Machine) | 11/25 standing_adduction | 11/26 weighted_standing_adduction | Corrected — Weighted adduction preserves machine resistance; standing is a catalogue approximation. |
| Hip Adduction (Cable) | 11/25 standing_adduction | 11/26 weighted_standing_adduction | Corrected — Weighted standing adduction preserves cable resistance; cable not named. |
| Lateral Band Walks | 11/11 lateral_walks_with_band_at_ankles | 11/11 lateral_walks_with_band_at_ankles | Retained — Compatible with the named movement; no stronger supported correction established. |
| Lateral Leg Raises | 11/21 side_lying_leg_raise | 11/21 side_lying_leg_raise | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Rear Kick (Machine) | 11/30 standing_rear_leg_raise | 11/31 weighted_standing_rear_leg_raise | Corrected — Weighted standing rear leg raise preserves machine resistance. |
| Standing Cable Glute Kickbacks | 11/30 standing_rear_leg_raise | 11/31 weighted_standing_rear_leg_raise | Corrected — Weighted standing rear leg raise preserves cable resistance. |
| Kettlebell Swing | 10/23 kettlebell_swing | 10/23 kettlebell_swing | Retained · limitation — Preserves the broad movement; this named technique, grip, angle, stance or starting position has no exact supported code established. |
| Ab Scissors | 5/49 bicycle | 5/65 scissors | Corrected — Scissors rather than bicycle movement. |
| Cable Core Pallof Press | 5/6 cable_core_press | 5/6 cable_core_press | Retained — Compatible with the named movement; no stronger supported correction established. |
| Cable Core Palloff Press | 5/6 cable_core_press | 5/6 cable_core_press | Retained · limitation — Compatibility alias for the corrected Pallof spelling; retain both table keys. |
| Cable Twist (Down to up) | 4/2 cable_woodchop | 4/1 cable_rotational_lift | Corrected — Cable rotational lift preserves the low-to-high direction. |
| Cable Twist (Up to down) | 4/2 cable_woodchop | 4/2 cable_woodchop | Retained — Compatible with the named movement; no stronger supported correction established. |
| Russian Twist (Bodyweight) | 5/46 russian_twist | 5/46 russian_twist | Retained — Compatible with the named movement; no stronger supported correction established. |
| Russian Twist (Weighted) | 5/46 russian_twist | 5/46 russian_twist | Retained · limitation — Preserves the broad movement; this named technique, grip, angle, stance or starting position has no exact supported code established. |
| Side Bend | 5/8 side_bend | 5/8 side_bend | Retained — Compatible with the named movement; no stronger supported correction established. |
| Side Bend (Dumbbell) | 5/9 weighted_side_bend | 5/9 weighted_side_bend | Retained — Compatible with the named movement; no stronger supported correction established. |
| Torso Rotation | 4/2 cable_woodchop | 4/2 cable_woodchop | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Ab Wheel | 5/18 kneeling_ab_wheel | 5/18 kneeling_ab_wheel | Retained · limitation — Preserves the broad movement; this named technique, grip, angle, stance or starting position has no exact supported code established. |
| Bicycle Crunch | 6/0 bicycle_crunch | 6/0 bicycle_crunch | Retained — Compatible with the named movement; no stronger supported correction established. |
| Bicycle Crunch Raised Legs | 6/0 bicycle_crunch | 6/0 bicycle_crunch | Retained · limitation — Preserves the broad movement; this named technique, grip, angle, stance or starting position has no exact supported code established. |
| Cable Crunch | 6/1 cable_crunch | 6/1 cable_crunch | Retained — Compatible with the named movement; no stronger supported correction established. |
| Crunch | 6/83 crunch | 6/83 crunch | Retained — Compatible with the named movement; no stronger supported correction established. |
| Crunch (Machine) | 6/28 kneeling_cable_crunch | 6/79 weighted_crunch | Corrected — Weighted crunch rather than kneeling cable crunch for a machine. |
| Crunch (Weighted) | 6/79 weighted_crunch | 6/79 weighted_crunch | Retained — Compatible with the named movement; no stronger supported correction established. |
| Decline Crunch | 6/83 crunch | 6/83 crunch | Retained · limitation — Preserves the broad movement; this named technique, grip, angle, stance or starting position has no exact supported code established. |
| Decline Crunch (Weighted) | 6/79 weighted_crunch | 6/79 weighted_crunch | Retained · limitation — Preserves the broad movement; this named technique, grip, angle, stance or starting position has no exact supported code established. |
| Flutter Kicks | 6/13 flutter_kicks | 6/13 flutter_kicks | Retained — Compatible with the named movement; no stronger supported correction established. |
| Heel Taps | 6/83 crunch | 6/83 crunch | Retained · limitation — Preserves the broad movement; this named technique, grip, angle, stance or starting position has no exact supported code established. |
| Hollow Rock | 6/24 hollow_rock | 6/24 hollow_rock | Retained — Compatible with the named movement; no stronger supported correction established. |
| Oblique Crunch | 6/83 crunch | 6/83 crunch | Retained · limitation — Preserves the broad movement; this named technique, grip, angle, stance or starting position has no exact supported code established. |
| Reverse Crunch | 6/46 reverse_crunch | 6/46 reverse_crunch | Retained — Compatible with the named movement; no stronger supported correction established. |
| Toes to Bar | 6/81 toes_to_bar | 6/81 toes_to_bar | Retained — Compatible with the named movement; no stronger supported correction established. |
| Elbow to Knee | 27/37 sit_up | 6/11 elbow_to_knee_crunch | Corrected — Elbow-to-knee crunch rather than generic sit-up. |
| Jackknife Sit Up | 27/37 sit_up | 27/31 v_up | Corrected — V-up is closer to a jackknife sit-up. |
| Sit Up | 27/37 sit_up | 27/37 sit_up | Retained — Compatible with the named movement; no stronger supported correction established. |
| Sit Up (Weighted) | 27/34 weighted_sit_up | 27/34 weighted_sit_up | Retained — Compatible with the named movement; no stronger supported correction established. |
| Toe Touch | 27/37 sit_up | 27/37 sit_up | Retained · limitation — Preserves the broad movement; this named technique, grip, angle, stance or starting position has no exact supported code established. |
| V Up | 27/31 v_up | 27/31 v_up | Retained — Compatible with the named movement; no stronger supported correction established. |
| Dragon Flag | 16/1 hanging_leg_raise | 5/65535 GENERIC core | Corrected — Generic core rather than wrong hanging leg raise; no dragon-flag code. |
| Dragonfly | 16/1 hanging_leg_raise | 5/65535 GENERIC core | Corrected — Generic core rather than wrong hanging leg raise; no dragonfly code. |
| Hanging Knee Raise | 16/0 hanging_knee_raise | 16/0 hanging_knee_raise | Retained · limitation — Preserves the broad movement; this named technique, grip, angle, stance or starting position has no exact supported code established. |
| Hanging Leg Raise | 16/1 hanging_leg_raise | 16/1 hanging_leg_raise | Retained — Compatible with the named movement; no stronger supported correction established. |
| Knee Raise Parallel Bars | 16/0 hanging_knee_raise | 16/0 hanging_knee_raise | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Leg Raise Parallel Bars | 16/1 hanging_leg_raise | 16/1 hanging_leg_raise | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Lying Knee Raise | 16/8 lying_straight_leg_raise | 16/65535 GENERIC leg_raise | Corrected — Generic leg raise without claiming straight knees. |
| Lying Leg Raise | 16/8 lying_straight_leg_raise | 16/8 lying_straight_leg_raise | Retained — Compatible with the named movement; no stronger supported correction established. |
| Mountain Climber | 19/34 mountain_climber | 19/34 mountain_climber | Retained — Compatible with the named movement; no stronger supported correction established. |
| Plank | 19/43 plank | 19/43 plank | Retained — Compatible with the named movement; no stronger supported correction established. |
| Bear Crawl | 19/4 bear_crawl | 19/4 bear_crawl | Retained — Compatible with the named movement; no stronger supported correction established. |
| Reverse Plank | 19/43 plank | 19/28 lying_reverse_plank | Corrected — Reverse plank rather than ordinary plank. |
| Side Plank | 19/66 side_plank | 19/66 side_plank | Retained — Compatible with the named movement; no stronger supported correction established. |
| Spiderman | 19/90 spiderman_plank | 19/90 spiderman_plank | Retained · limitation — Preserves the broad movement; this named technique, grip, angle, stance or starting position has no exact supported code established. |
| Superman | 13/29 superman_from_floor | 13/29 superman_from_floor | Retained — Compatible with the named movement; no stronger supported correction established. |
| Clean | 18/11 clean | 18/11 clean | Retained — Compatible with the named movement; no stronger supported correction established. |
| Clean Pull | 18/11 clean | 18/65535 GENERIC olympic_lift | Corrected — Generic Olympic lift rather than claiming a completed clean; no exact clean-pull code. |
| Clean and Jerk | 18/5 clean_and_jerk | 18/5 clean_and_jerk | Retained — Compatible with the named movement; no stronger supported correction established. |
| Clean and Press | 18/5 clean_and_jerk | 18/27 clean_and_press | Corrected — Exact clean and press, not clean and jerk. |
| Dumbbell Snatch | 18/16 single_arm_dumbbell_snatch | 18/25 dumbbell_snatch | Corrected — Exact dumbbell snatch without asserting a one-arm variant. |
| Hang Clean | 18/0 barbell_hang_power_clean | 18/0 barbell_hang_power_clean | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Hang Snatch | 18/6 barbell_hang_power_snatch | 18/6 barbell_hang_power_snatch | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Kettlebell Clean | 18/11 clean | 18/11 clean | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Kettlebell Snatch | 18/18 single_arm_kettlebell_snatch | 18/18 single_arm_kettlebell_snatch | Retained — Compatible with the named movement; no stronger supported correction established. |
| Power Clean | 18/2 barbell_power_clean | 18/2 barbell_power_clean | Retained — Compatible with the named movement; no stronger supported correction established. |
| Power Snatch | 18/3 barbell_power_snatch | 18/3 barbell_power_snatch | Retained — Compatible with the named movement; no stronger supported correction established. |
| Press Under | 18/11 clean | 18/65535 GENERIC olympic_lift | Corrected — Generic Olympic lift rather than a clean; no press-under code. |
| Snatch | 18/9 barbell_snatch | 18/9 barbell_snatch | Retained — Compatible with the named movement; no stronger supported correction established. |
| Split Jerk | 18/10 barbell_split_jerk | 18/10 barbell_split_jerk | Retained — Compatible with the named movement; no stronger supported correction established. |
| Kettlebell High Pull | 18/8 barbell_high_pull | 18/8 barbell_high_pull | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Box Jump | 20/13 high_box_jump | 20/33 box_jump | Corrected — Exact box jump without assuming high box. |
| Frog Jumps | 20/3 body_weight_jump_squat | 20/3 body_weight_jump_squat | Retained · limitation — Preserves the broad movement; this named technique, grip, angle, stance or starting position has no exact supported code established. |
| High Knee Skips | 20/3 body_weight_jump_squat | 20/65535 GENERIC plyo | Corrected — Generic plyometric exercise rather than unrelated jump squat; no exact high-knee skip. |
| Jump Squat | 20/3 body_weight_jump_squat | 20/3 body_weight_jump_squat | Retained — Compatible with the named movement; no stronger supported correction established. |
| Lateral Box Jump | 20/19 lateral_plyo_squats | 20/33 box_jump | Corrected — Box jump preserves the box jump movement; lateral direction not represented. |
| Ball Slams | 20/25 medicine_ball_slam | 20/25 medicine_ball_slam | Retained — Compatible with the named movement; no stronger supported correction established. |
| Sled Push | 20/29 squat_jump_onto_box | 29/65535 GENERIC total_body | Corrected — Generic total-body exercise rather than squat jump onto box; exact sled category is not supported. |
| Burpee | 29/0 burpee | 29/0 burpee | Retained — Compatible with the named movement; no stronger supported correction established. |
| Burpee Over the Bar | 29/0 burpee | 29/18 total_body_burpee_over_bar | Corrected — Exact burpee over bar. |
| Burpee Broad Jumps | 29/0 burpee | 29/0 burpee | Retained · limitation — Preserves the broad movement; this named technique, grip, angle, stance or starting position has no exact supported code established. |
| Farmers Walk | 3/1 farmers_walk | 3/1 farmers_walk | Retained — Compatible with the named movement; no stronger supported correction established. |
| Suitcase Carry (Dumbbell) | 3/1 farmers_walk | 3/1 farmers_walk | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Sled Pull | 3/65535 GENERIC carry | 3/65535 GENERIC carry | Retained · generic — Existing intentional category-only mapping; no safer supported specific code established. |
| Warm Up | 31/65535 GENERIC warm_up | 31/65535 GENERIC warm_up | Retained · generic — Existing intentional category-only mapping; no safer supported specific code established. |
| Bird Dog | 11/1 dead_bug | 5/48 arm_and_leg_extension_on_knees | Corrected — Exact arm-and-leg extension on knees, not supine dead bug. |
| Dead Bug | 11/1 dead_bug | 11/1 dead_bug | Retained — Compatible with the named movement; no stronger supported correction established. |
| Dead Hang | 21/38 pull_up | 21/65535 GENERIC pull_up | Corrected — Generic pull-up category without claiming an actual pull-up repetition; no dead-hang code. |
| Downward Dog | 31/65535 GENERIC warm_up | 31/65535 GENERIC warm_up | Retained · generic — Existing intentional category-only mapping; no safer supported specific code established. |
| Front Lever Hold | 21/38 pull_up | 5/20 modified_front_lever | Corrected — Modified front lever is a closer approximation than pull-up. |
| Front Lever Raise | 21/38 pull_up | 5/20 modified_front_lever | Corrected — Front lever variation is closer than pull-up; raise trajectory not represented. |
| Handstand Hold | 22/25 handstand_push_up | 29/65535 GENERIC total_body | Corrected — Generic total-body rather than the dynamic handstand push-up; no handstand hold code. |
| Handstand Push Up | 22/25 handstand_push_up | 22/25 handstand_push_up | Retained — Compatible with the named movement; no stronger supported correction established. |
| Jack Knife (Suspension) | 6/83 crunch | 5/33 trx_suspended_jackknife | Corrected — Exact TRX/suspended jackknife. |
| L-Sit Hold | 16/1 hanging_leg_raise | 5/88 l_sit | Corrected — Exact L-sit rather than hanging leg raise. |
| Landmine 180 | 4/2 cable_woodchop | 4/2 cable_woodchop | Retained · limitation — The named FIT exercise preserves the movement, but its equipment or support differs; no more faithful supported code was established. |
| Lying Neck Curls | 65534/0 UNKNOWN | 65534/0 UNKNOWN | Retained · blocked — No verified neck-exercise code in supported categories; strict mode blocks rather than guesses. |
| Lying Neck Curls (Weighted) | 65534/0 UNKNOWN | 65534/0 UNKNOWN | Retained · blocked — No verified neck-exercise code in supported categories; strict mode blocks rather than guesses. |
| Lying Neck Extension | 65534/0 UNKNOWN | 65534/0 UNKNOWN | Retained · blocked — No verified neck-exercise code in supported categories; strict mode blocks rather than guesses. |
| Lying Neck Extension (Weighted) | 65534/0 UNKNOWN | 65534/0 UNKNOWN | Retained · blocked — No verified neck-exercise code in supported categories; strict mode blocks rather than guesses. |
| Kettlebell Around the World | 5/46 russian_twist | 5/65535 GENERIC core | Corrected — Generic core rather than claiming Russian twist; no exact waist kettlebell orbit. |
| Kettlebell Halo | 25/3 bent_arm_lateral_raise_and_external_rotation | 25/65535 GENERIC shoulder_stability | Corrected — Generic shoulder stability rather than unrelated lateral raise and external rotation; no halo code. |
| Kettlebell Turkish Get Up | 29/0 burpee | 5/89 turkish_get_up | Corrected — Exact Turkish get-up rather than burpee. |
| Aerobics | 2/65535 GENERIC cardio | 2/65535 GENERIC cardio | Retained · generic — Existing intentional category-only mapping; no safer supported specific code established. |
| Air Bike | 2/65535 GENERIC cardio | 2/65535 GENERIC cardio | Retained · generic — Existing intentional category-only mapping; no safer supported specific code established. |
| Battle Ropes | 2/65535 GENERIC cardio | 2/65535 GENERIC cardio | Retained · generic — Existing intentional category-only mapping; no safer supported specific code established. |
| Boxing | 2/65535 GENERIC cardio | 2/65535 GENERIC cardio | Retained · generic — Existing intentional category-only mapping; no safer supported specific code established. |
| Climbing | 2/65535 GENERIC cardio | 2/65535 GENERIC cardio | Retained · generic — Existing intentional category-only mapping; no safer supported specific code established. |
| Cycling | 2/65535 GENERIC cardio | 2/65535 GENERIC cardio | Retained · generic — Existing intentional category-only mapping; no safer supported specific code established. |
| Elliptical Trainer | 2/65535 GENERIC cardio | 2/22 elliptical | Corrected — Exact elliptical exercise in supported cardio category. |
| HIIT | 2/65535 GENERIC cardio | 2/65535 GENERIC cardio | Retained · generic — Existing intentional category-only mapping; no safer supported specific code established. |
| Hiking | 32/1 walk | 32/1 walk | Retained — Compatible with the named movement; no stronger supported correction established. |
| Jump Rope | 2/6 jump_rope | 2/6 jump_rope | Retained — Compatible with the named movement; no stronger supported correction established. |
| Jumping Jack | 2/12 jumping_jacks | 2/12 jumping_jacks | Retained — Compatible with the named movement; no stronger supported correction established. |
| Pilates | 2/65535 GENERIC cardio | 2/65535 GENERIC cardio | Retained · generic — Existing intentional category-only mapping; no safer supported specific code established. |
| Rowing Machine | 2/65535 GENERIC cardio | 2/65535 GENERIC cardio | Retained · generic — Existing intentional category-only mapping; no safer supported specific code established. |
| Ski Erg | 2/65535 GENERIC cardio | 2/65535 GENERIC cardio | Retained · generic — Existing intentional category-only mapping; no safer supported specific code established. |
| Recumbent Bike | 2/65535 GENERIC cardio | 2/65535 GENERIC cardio | Retained · generic — Existing intentional category-only mapping; no safer supported specific code established. |
| Skating | 2/65535 GENERIC cardio | 2/65535 GENERIC cardio | Retained · generic — Existing intentional category-only mapping; no safer supported specific code established. |
| Skiing | 2/65535 GENERIC cardio | 2/65535 GENERIC cardio | Retained · generic — Existing intentional category-only mapping; no safer supported specific code established. |
| Snowboarding | 2/65535 GENERIC cardio | 2/65535 GENERIC cardio | Retained · generic — Existing intentional category-only mapping; no safer supported specific code established. |
| Spinning | 2/65535 GENERIC cardio | 2/23 spinning | Corrected — Exact spinning exercise in supported cardio category. |
| Stretching | 31/65535 GENERIC warm_up | 31/65535 GENERIC warm_up | Retained · generic — Existing intentional category-only mapping; no safer supported specific code established. |
| Swimming | 2/65535 GENERIC cardio | 2/65535 GENERIC cardio | Retained · generic — Existing intentional category-only mapping; no safer supported specific code established. |
| Treadmill | 2/65535 GENERIC cardio | 2/65535 GENERIC cardio | Retained · generic — Existing intentional category-only mapping; no safer supported specific code established. |
| Yoga | 29/65535 GENERIC total_body | 29/65535 GENERIC total_body | Retained · generic — Existing intentional category-only mapping; no safer supported specific code established. |
| High Knees | 2/65535 GENERIC cardio | 2/65535 GENERIC cardio | Retained · generic — Existing intentional category-only mapping; no safer supported specific code established. |
| Sprints | 32/3 sprint | 32/3 sprint | Retained — Compatible with the named movement; no stronger supported correction established. |
| Cable Pull Through | 10/11 hip_raise | 4/0 cable_pull_through | Corrected — Exact cable pull-through rather than hip raise. |
| Running | 32/0 run | 32/0 run | Retained — Compatible with the named movement; no stronger supported correction established. |
| Walking | 32/1 walk | 32/1 walk | Retained — Compatible with the named movement; no stronger supported correction established. |

## Qualification

Local static checks: full FIT-catalog audit, source/TS generator parity,
existing-ID refresh/check, source AST and synthetic lookup parity. The focused
tests and full CI including real Postgres, web build/synthetic rehearsals and
D5 on the exact signed candidate are still required before an authorized merge.
No real Garmin write or re-sync is authorized by this evidence.

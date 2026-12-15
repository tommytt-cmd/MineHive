# SLVR reference animation analysis

Analysis only. No application implementation was changed for this task.

## Capture and evidence status

Reference: https://slvr.fun/; desktop viewport and video: 1280 × 720; normal motion; disconnected wallet; passive observation without placing a bet. Captured using Playwright MCP `browser_start_video` with `fps: 30`, then `browser_stop_video`. All timings below are video-relative, not wall-clock times.

**Two-complete-round verification remains blocked by repeatable browser/capture stalls.** The first MCP recording is 200.633 seconds, VP9, 30/1 FPS. The recorded browser output stops advancing at approximately 76.533 seconds. Its repeated final image is not evidence of a two-minute game hold. It contains an initial partial round/result/reset and one subsequent complete countdown/resolve/reveal, but the latter reset was not captured successfully. This attempt cannot establish two complete rounds.

Artifacts:

- `reference.webm`: second MCP capture, 278.900 seconds, VP9, 1280 × 720, 30/1 FPS (30,724,755 bytes). Its frozen tail is explicitly excluded from animation timing.
- `analysis/attempt-1.webm`: preserved first attempt.
- `analysis/frames/second-0001.png` through `second-0201.png`: chronological 1 FPS images from the first recording; index 1 corresponds to t=0.
- `analysis/sheets/overview-01.jpg` through `overview-13.jpg`: all those extracted images in chronological order, left to right, top to bottom. Padding cells in the final sheet are black, not browser states.
- `analysis/detail/opening-01.jpg` through `opening-06.jpg`: 10 FPS image sequence beginning at t=1.5s.
- `analysis/detail/round-01.jpg` through `round-09.jpg`: 5 FPS image sequence beginning at t=57s.
- `analysis/native/knockout-30fps.jpg`, `winner-flip-30fps.jpg`, and `reset-30fps.jpg`: consecutive native-rate grid crops at t=72.9s, 75.9s, and 7.3s respectively. Read left to right, top to bottom; label time is relative to the stated offset.
- `analysis/source/reference.css`: reference stylesheet downloaded during the preceding inspection; supplemental exact CSS durations, not a replacement for video evidence.

The extracted images were actually viewed chronologically. State descriptions below derive from these images. CSS values are explicitly distinguished from frame estimates. A 30 FPS file does not guarantee a newly rendered browser image every 33.3ms: repeated images, timer jumps, and capture stalls occur. Do not infer an exact browser animation duration from a frozen section.

## Second capture: final reference.webm

MCP was recovered by closing the browser and navigating again. The second recording ran without intermediate MCP evaluation, snapshot, or wait calls; waiting used the external clock. This rules out the intermediate wait call as a necessary cause, but does not establish the actual stall cause. `browser_stop_video` was invoked for both captures. The first returned a saved-video link after slow browser teardown. The second stop call has not returned its tool response; its finalized, decodable 278.900s WebM was recovered from Playwright's temporary video directory, copied to reference.webm, and checked with FFprobe. Browser close was requested after each stall.

Finalized-file evidence is in `analysis/final-frames/second-0001.jpg` through `second-0279.jpg` (1 FPS, 640 × 360), `analysis/final-sheets/overview-01.jpg` through `overview-18.jpg`, and `analysis/final-detail/reveal-01.jpg` through `reveal-05.jpg` (5 FPS transition samples, offset 125s). These saved-file images take precedence over the earlier growing-file previews in `attempt-2-preview/` and `attempt-2-sheets/`; partially written WebM decoding is not authoritative for timing. First-attempt frame paths below always refer to `analysis/attempt-1.webm`, not the final reference.webm.

| Final video time | Observed state | Evidence / interpretation |
| --- | --- | --- |
| 0–~9s | Loading skeletons | Header and grid populated structurally; live values not ready. |
| ~10–18s | Mid-round countdown | Data appears; timer reels catch up to the current round, then count down through the teens. This round started before capture. |
| ~19–22s | Yellow warning | Yellow timer border and digits, through 00:06. |
| ~23–27s | Red critical countdown | Red glow, 00:05 to 00:01; closing action appears before timeout. |
| ~28–57s | Resolving | Grid remains normal and timer reads Resolving… for about 30s. No winner is visible in the 1 FPS sequence. |
| ~58–61s | Next countdown begins | Time Left returns to 01:00 while previous amounts remain briefly. |
| ~62s | Data/grid reset | Payload becomes 0.4725, tile amounts become 0.0009, Total Deployed becomes 0.0236. There is no visually established result reveal for the earlier partial round in these samples; do not invent one. |
| ~62–110s | Full active-round countdown | Normal grid and white timer; public totals update near round end. |
| ~111–115s | Yellow warning | Displayed 00:10 through 00:06. |
| ~116–120s | Red critical countdown | Displayed 00:05 through 00:01, then Resolving…. |
| ~121–126.1s | Resolving | About 5s, shorter than the earlier resolving wait. |
| ~126.2–126.6s | Reveal lead-in | Roll strip appears above Payload; Next Round shows 00:25; selection controls dim. |
| ~126.7–130.3s | Knockout waves | Pale flashes, receding losing cards and scattered survivor elimination, visually consistent with the first attempt. Payload briefly rolls while elimination continues. |
| ~130.4–130.6s | Tile 8 winner flip | The winner turns edge-on, reveals a bright pale/silver back with dark 0.0014 amount, and gains white bloom. Last other survivor flashes in parallel. |
| ~131–278.9s | Repeated final output | Roll 253, Next Round 00:20, Payload 0.4725, Total Deployed 0.0358, tile 8 winner. No subsequent countdown progress or reset is visible. This is excluded from game-state duration estimates. |

The second recording confirms the same reveal structure but **does not satisfy the requested two complete rounds including resets**. The first attempt contains a visible prior-result reset and a subsequent reveal; the second contains one complete countdown through reveal. Combining these fragments would still not prove two continuous complete cycles. Analysis of observed states is documented; exhaustive workflow verification remains incomplete. A stable browser/rendering recording environment is required before further implementation.

## Observed state sequence: first capture

| Video time | State / trigger | Observed visual behavior | Duration and confidence |
| --- | --- | --- | --- |
| 0–~2.0s | Initial data loading | Grid frames and tile IDs already exist; amounts, counters, APY, price, and statistics show short dark skeleton bars. Manual panel is visible with amount zero. | Approximately 2s in this session; data dependent. |
| ~2.1–3.1s | Hydration into an already resolving round | Amounts become 0.0014, Payload 0.4687, Total Deployed 0.0338. A roll strip appears above Payload. Timer reads `Next Round 00:06`; deploy action reads `Round closing…`. | This is a partial round, not a fresh 60s countdown. |
| ~3.1–3.4s | Initial result treatment | Tile 19 remains prominent while other tiles shrink/dim together. Winner gains a bright silver edge and halo; the interior turns pale, with dark amount text. | Cannot measure the full initial elimination sequence: capture joined late. |
| ~3.4–7.5s | Initial winner hold | Tile 19 remains bright with varying glow and pale surface; losing tiles remain dark and recessed. Roll-strip values keep changing. Timer moves from Next Round into a new Time Left countdown before the grid resets. | About 4s of visible hold; timer jumps mean this is not a reliable nominal hold duration. |
| ~6.0s | Next round timer starts before grid reset | Time Left reaches 01:00 and then rolls toward 00:59/00:58 while the prior winner remains visible. | Timer and grid reset are not the same event. |
| ~7.6s | Grid reset | All 25 full-size front faces return together; winner treatment disappears. Tile amounts and Total Deployed roll to new values. | Reset is abrupt at the sampled frame boundary; value settling takes roughly 0.5–0.7s. Native sequence shows the change between ~7.57 and 7.60s. |
| ~8.3–52.5s | Betting/countdown | All tiles are visible and bright-edged. White Time Left digits count down. Small top-right tile counters and amounts can update. Payload, total, and header values update without layout changes. | Normal one-second cadence mixed with skipped/catch-up values in this capture. Do not derive round length from this wall-time segment alone. |
| ~52.6–58.1s | Warning countdown | Time Left frame and digits become yellow at displayed 00:10, staying yellow through 00:06. | Threshold visually bracketed around 10 seconds. |
| ~58.2–62.3s | Critical countdown / closing | Frame and digits turn red at displayed 00:05, with a red exterior glow. Digits visibly roll vertically. `Round closing…` appears by ~60.4s while timer is still at 00:02. | Red state lasts roughly 4.1s in the capture. Closing is not exclusively a zero-triggered action. |
| ~62.4–72.1s | Timeout / resolving wait | Red timer is replaced by neutral `Next Round` / `Resolving…`. Grid is still fully populated and bright; no immediate winner at zero. Deploy remains `Round closing…`. | Approximately 9.7s here, dependent on result availability. A clean static 00:00 is not established in the sampled images. |
| ~72.2–73.1s | Result arrives / roll starts | `Resolving…` changes to Next Round 00:21. A compact `ROLL … of 750` strip appears above Payload with rapidly changing Digital-7 values. Grid initially remains normal; selection buttons dim during reveal. | Roughly 1s lead-in before first obvious elimination flash. |
| ~73.23–76.2s | Staged elimination | Several dispersed tiles flash pale blue-white at a time; each recedes/shrinks and fades dark. Subsequent groups flash while prior groups stay dim. More survivors disappear on successive beats until only tile 4 remains. | Approximately 3s for the visible staggered sequence, not 24 identical simultaneous fades. |
| ~74.0s | Statistics update during reveal | Payload rolls from 0.4687 to 0.4694 while knockout waves continue. Total Deployed stays 0.0400 and Your Deployed stays 0.0000. | Parallel data animation, independent of winner flip. |
| ~76.23–76.53s | Winner flip and bright reveal | Tile 4 rotates around its vertical axis: narrow edge-on face, then silver/pale back with dark text. A white border, bloom, and expansion appear. Another surviving tile completes its knockout in parallel. | Only the first ~0.3s is reliable before output stalls. |
| ~76.533–200.633s | Capture/browser stall | Same tile 4 result image, `Next Round 00:17`, roll 75, and amounts repeat. | Not a game state or valid result-hold duration. Later winner pulse, rings, and reset cannot be timed from this section. |

## Visual effects and transitions

### Countdown and data digits

The timer is an odometer-style vertical digit reel rather than a text crossfade: outgoing and incoming digits can coexist at different vertical positions, clipped to the number slot. This occurs on ordinary seconds, critical seconds, and large time corrections. Amounts in tiles, Payload, Total Deployed, and header values also animate through rolling digit columns. Unchanged digits remain aligned; containers retain fixed geometry. In the reset sequence, values visibly pass intermediate digits before settling.

Timer treatment progresses from neutral dark border / white digits to yellow border / yellow digits at 00:10, then red border / red digits and a diffuse red halo at 00:05. The resolving state removes the urgency color and replaces the number with text. No full-screen blackout is observed in this normal result.

### Knockout waves

A losing tile flashes a cool pale fill, pops slightly toward the viewer, then retreats into depth and fades to a small, dark card. It does not simply vanish. Diminished tile IDs and amounts remain faintly visible. Different groups start on successive beats, with overlap between a group's flash/fade and the next group's flash. The wave order is spatially scattered, not a left-to-right wipe. Existing eliminated tiles retain their dark state through the winner reveal.

The native-rate image sequence around 73.23s shows the pale flash first; subsequent images show reduced apparent tile size and opacity. At ~76.23s, the last losing tile flashes while tile 4 starts turning edge-on.

### Winner

The winner is distinguished by a Y-axis card flip, a luminous silver edge, pale/translucent interior, dark bold number, strong soft white bloom, and apparent outward scale punch. In the initial partial result, the winner's interior and halo alternate in brightness while losing cards stay recessed. The second result freezes shortly after its first reveal; do not claim that its full strobe/pulse sequence was visually verified.

### Reset

The prior result persists briefly after the next round timer starts. Then all front faces return at full brightness and size together. At the same time the winner appearance and dimmed losing state clear, and the displayed tile amounts roll to the new-round values. Total Deployed rolls independently. No page navigation or header replacement occurs.

### Ambient motion

The black background contains slowly moving broad folds/ribbons, with low-contrast highlights. The amount input has a subtle moving dotted shimmer. Metallic borders vary with position and light; the prominent winner has brighter flowing texture. Header, statistics cards, manual panel, ETH icons, and chat tab retain their positions throughout the game sequence. There are no particle confetti effects visible in these frames.

## Supplemental CSS timing specifications

These are exact declarations in `analysis/source/reference.css`. They explain observed effects, but are not claims that every animation completed in the stalled video. `--u` scales grid-relative distances. Absolute initiation/stagger times come from the frame sequence above; CSS alone does not establish orchestration or server timing.

| Effect / trigger | Declared duration / delay / easing | Properties and visual result |
| --- | --- | --- |
| Tile front face state change | background 420ms; shadow 300ms | Revealed face becomes transparent; selected front adds white at 5% opacity. |
| Normal tile transform | 440ms, cubic-bezier(.45,0,.2,1) | Return transform; shadow 220ms ease-out; opacity 500ms ease-out. |
| Tile hover | 250ms, cubic-bezier(.22,1,.36,1) | translateY(-3px), scale(1.05), raised stacking order. Not exercised in passive capture. |
| Tile press | 110ms | Return to translateY(0), scale(1). Touch press uses scale(.93), 90ms. Not exercised here. |
| Selection ring | opacity in 200ms; out 300ms ease-out | 2px white inset ring plus inner/outer glow. Not exercised here. |
| Selection cloud | opacity 340ms | Canvas layer inside tile. Not exercised here. |
| Knockout depth | 560ms, cubic-bezier(.36,0,.22,1), fill both | Z 0 → +16u at 16% → -165u at end. |
| Knockout dim | 560ms, same easing | Opacity holds 1 through 16%, then drops to .15. |
| Knockout flash | 440ms ease-out, plus depth animation | Overlay opacity 0 → 1 at 8% → 0 at 45%; pale white/blue gradient with screen blend. |
| Winner card flip | 620ms, cubic-bezier(.34,1.28,.42,1) | rotateY(180deg), preserve-3d, hidden backfaces. |
| Winner scale punch | 900ms, delay 290ms, cubic-bezier(.22,1,.36,1) | Scale 1 → 1.14 at 9% → .985 at 32% → 1.035 at 57% → .997 at 80% → 1. |
| Winner shock rings | 2600ms, delays 290ms and 790ms, cubic-bezier(.16,1,.3,1) | Two rounded rings expand scale .9 → 2.5, fade out, blur 0 → 12px; second has .7 strength. Full rings not verified in stalled section. |
| Winner strobe | 640ms, delay 290ms, step-end | Alternating brightness 1.55 and normal, white 26px/8px glow. |
| Winner steady pulse | 2000ms infinite, delay 1220ms, cubic-bezier(.4,0,.6,1) | Midcycle brightness 1.18 and 28px/6px halo. |
| Winner edge chase | 1150ms linear infinite, delay 290ms | Conic white highlights rotate 360° around masked border. |
| Winner glass card | static treatment | 20px backdrop blur, 10% white background, silver gradient border. |
| Flowing metal | 7000ms ease-in-out infinite alternate | Background position moves +58% X and +42% Y; hot metal texture for winner. |
| Metal hover movement | 300ms hover; 520ms return, cubic-bezier(.22,1,.36,1) | Texture moves +34% X and +30% Y. |
| Liquid control hover | 240ms transform; press 110ms | translateY(-2px) on hover. |
| Amount dotted shimmer | 8000ms ease-in-out infinite | Background moves 100% → 0 by 70%, holding until end; SVG mask; may pause when idle. |
| Panel content swap | 180ms ease-out | Opacity 0 → 1. Passive round capture does not exercise Manual/Auto switch. |

## States not established by this recording

- Two complete start-to-reset rounds: not established after two MCP recording attempts. Both outputs repeat a winner-reveal frame before the following reset.
- User-selected tiles, submitting a real deployment, connected-wallet outcomes, personal win/loss rewards, insufficient balance, Auto configuration, and wallet modals: not exercised; no transactions were authorized or needed for passive animation analysis.
- Jackpot branch: not observed. The stylesheet contains a separate veil/title/reel system; its presence does not prove a jackpot occurred. Declared values include veil 750ms default, title 720ms from scale 2.4/blur 10px, tile pop 650ms default, reel loop 240ms, and digit lock punch 620ms. Treat as unverified source-only behavior.
- Mobile round behavior and reduced-motion behavior were not recorded in this task. The CSS disables many transform/loop animations under reduced motion, but that mode must be validated separately.
- Exact nominal network resolution and result-hold durations cannot be fixed from a single healthy round. Timer corrections and the stalled capture make fixed hard-coded timings unsafe.

## Reproduction commands

Run from the `slvr-recreation` directory. These commands extract video pixels; they do not reconstruct frames from DOM data.

```sh
ffprobe -v error -show_entries stream=codec_name,width,height,r_frame_rate -show_entries format=duration,size -of json reference.webm
ffmpeg -i analysis/attempt-1.webm -vf "fps=1,drawtext=text='%{pts\:hms}':x=12:y=12:fontsize=24:fontcolor=white:box=1:boxcolor=black@0.8" analysis/frames/second-%04d.png
ffmpeg -framerate 1 -i analysis/frames/second-%04d.png -vf 'scale=384:216,tile=4x4' -fps_mode vfr analysis/sheets/overview-%02d.jpg
```

No implementation should proceed until the two-round evidence gap is resolved or explicitly accepted.


## HIVE live-round presentation fixes

These notes describe the HIVE frontend, separately from the original reference
video analysis above. The browser was observed against the live testnet through
round 33 advancing to round 34. Both rounds were empty: they remained resolving
until the keeper advanced them, and correctly displayed no winning cell. There
were no page exceptions. RPC delays/stale snapshots limited live observation; a
funded live settlement was not observed during this check.

The funded-round workflow is checked in Chromium with controlled RPC responses
through the actual React page and CSS/Framer Motion animations. This is a frontend
replay, not evidence of a new on-chain funded settlement.

| State | Trigger and duration | Presentation |
| --- | --- | --- |
| Betting | Current on-chain deadline is still in the future | Deadline uses chain time sampled when the block arrives. Urgency remains yellow at 10 seconds and danger red at 5 seconds. |
| Resolving | Deadline expires; duration depends on beacon and keeper | Entry controls lock, but the board remains bright. Bee searches without choosing a winner. Status distinguishes waiting for the committed beacon, verified beacon awaiting settlement, and empty round awaiting advancement. |
| Reveal | A settled, nonempty previously displayed round arrives | Freeze that round and its deposits atomically; scattered groups of three lose every 420ms after a 600ms lead-in. Bee approaches the verified winning cell once over 4800ms. No new-round board flashes first. |
| Winner | 4800ms after reveal starts; holds for 5000ms | All 24 losers are recessed. The winning hexagon flips and pulses with its existing hexagonal outline. Bee stays at that winner instead of repeating its approach. |
| Reset | 9800ms after reveal starts; lasts 700ms | Winner and loser treatments clear, the reset glyph replaces the countdown, and the bee returns to hover. |
| Next round | Presentation ends at 10500ms, or user chooses Return to live round | Show the latest accepted round, real remaining time and current deposits. Clear old selections/highlights. The next live round countdown is also shown during the previous result. |

An initial page load does not replay a stale previous result. Empty rounds never
create a winner reveal. Older block/round responses cannot roll the display back.
If polling skips rounds, the exact participating round previously displayed is
fetched before its result is presented. Per-round account reads preserve the
user’s contribution during the previous result. Reduced-motion preference keeps
the bee static while preserving the verified result and phase timing.

Regression checks live in `tests/round-workflow.spec.ts`. The initial recording
and extracted frames are under `screenshots/round-workflow-before/`; corrected
workflow screenshots are produced under `test-results/` by the browser tests.


## User-provided HIVE reference — hive.mp4

This section supersedes the bee-flight and normal status-layout decisions in the
previous HIVE fixes section. Source: `/mnt/c/Users/HP/Downloads/Telegram Desktop/hive.mp4`,
35.7 seconds, 496 × 848, 30 fps. FFmpeg extracted sequential PNGs at 2 fps; every
sequence was inspected in order, including individual reveal/winner/reset images.
Times below have approximately 0.5-second sampling precision.

| Clip time | Observed state and effects |
| --- | --- |
| 0–~12s | Countdown begins at 00:13. Bee hovers above the top middle hexagon. Numbers roll as deposits change. Timer becomes amber around 10 seconds and red at 5 seconds. |
| ~12–24s | RESOLVING with three gold dots. All cells remain full size and bright. Bee repeatedly searches across the whole grid; no cells disappear at zero. |
| ~24–28.8s | REVEALING keeps the same three dots. Spatially scattered groups of cells flash, shrink and darken. The bee continues its search loop throughout elimination, without approaching the winner early. |
| ~28.8–33.8s | WINNER #15. The final hexagon flips gold and emits expanding hexagonal pulses. The bee travels to it over roughly 0.8 seconds, then hovers just above it. The header, stats and grid keep their positions. |
| ~33.8–34.5s | NEXT ROUND shows a numeric 01:00. All hexagons return to full size and brightness together. The bee returns toward the top center. Old amounts briefly remain before rolling to the next values. |
| ~34.5–35.7s | CLOSES IN resumes. New deposits roll in, and normal top-center bee hovering resumes. |

The interface is compact: shared header, round clock/pool, Total/Yours row, then
the board. No testnet banner, normal round-status paragraph, settlement paragraph
or result bar occupies space above the board. Error/retry feedback remains visible
when needed. Return-to-live is a quiet action in the existing grid toolbar.
Amounts normally use four decimals; tiny nonzero testnet amounts retain extra
precision so they do not appear to be zero.

Live differences from the simulated clip: actual on-chain remaining time is shown
during reset (01:00 only when 60 seconds really remain); settlement delays are not
forced to 12 seconds. Winner rewards use the contract's native winnings. The
clip's mock pool, per-cell counters and Roll 432 / 750 are not fabricated for live
data. The existing stable snapshots and skipped-poll recovery are retained.

`tests/round-workflow.spec.ts` now checks searching through elimination, landing
after the winner flip, numeric reset, stable grid placement, and a 390 × 667 mobile
reference sequence (the source recording has the same aspect ratio).


## Empty-round flow

When an active round closes with zero deposits, the clock shows **No entries this
round** beneath **ROUND CLOSED**. Cells stay bright and the bee stays in its idle
hover; no search, elimination or winner is implied. The frontend waits for the
keeper's confirmed next-round snapshot. It then plays only the existing brief
reset animation for 700ms, keeps the empty-round message in the reward area during
that transition, and automatically resumes the latest on-chain countdown.

Initial page loads do not replay old empty rounds. Repeated polling does not
restart the reset. Empty rounds have no winning-cell value or loser sequence in
the presentation state. Desktop and mobile browser regressions cover the visible
message, locked entry controls, idle bee, reset animation, automatic next round,
and absence of winner/elimination highlights. Contract and keeper logic are
unchanged.

## Scheduled next-round opening

For new GridMining deployments, a funded settlement schedules the next opening 16 seconds later: an 11-second result window (the existing 10.5-second presentation aligned within whole-second contract timestamps), then a five-second `NEXT IN` countdown. An empty round gets a one-second reset window and the same five-second countdown. The `waiting` phase clears winner highlights and locks cell entry. At `startTime`, the UI changes to `CLOSES IN 01:00` and betting becomes eligible. Result presentation and countdown use the shared chain schedule; reconnecting does not restart them. Contracts reject early manual and automated entries. Existing deployed contracts require replacement before this schedule is effective.

## Winner turn and color — hive.mp4 follow-up

Inspected extracted video frames in sequence at 100ms intervals from 26–30s.
Near 29s, after the last losing cells fade, winning cell 15 turns about its
vertical axis: the charcoal front narrows, the yellow reverse face rotates into
view, and the amount remains readable in dark ink. Two translucent hexagonal
ripples expand around it as the bee lands above. The winning face stays yellow
through the remaining result hold.

The frontend retains its 620ms Y-axis flip and now explicitly transitions the
reverse hexagon from charcoal to bright yellow during that turn. Winner fill
and ink take precedence over selected and hovered cell styles; those styles
previously could darken the reverse face. Effects remain hexagonal. Reduced
motion shows the final yellow face directly, without the turn or fill animation.

Desktop and mobile Playwright checks pause the actual flip at 0ms, 150ms and
620ms, verify intermediate 3D rotation and final fill/ink, and capture each stage
while the cell is selected and hovered. The complete mobile reference sequence
and production build also pass. This change is frontend-only.

## Bee wing movement

The existing transparent bee artwork is rendered through complementary SVG wing
and body layers. The bitmap itself is unchanged. The wings pivot around their
attachment point while the body retains its existing bobbing and flight path.

- Hovering: a gentle 280ms wing cycle, rotating -4 to +5 degrees.
- Search/reveal flight: a faster 140ms cycle, rotating -13 to +9 degrees with
  vertical compression to suggest the wings tilting through the air.
- Winner landing, pause or reduced motion: wings return to their original pose.

Enlarged raised/lowered/resting screenshots were inspected to check separation
at the wing root. The desktop workflow verifies actual transform changes during
flight and no wing animation after landing; the mobile result workflow and
production build also pass.

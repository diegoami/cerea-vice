# Work package A — economical town presentation

This report records the earlier implementation and measurements. The later
[playtest follow-up](PLAYTEST_IMPROVEMENTS.md) supersedes its typography, static
passenger, fixed dispatch, fare and temporary-player-profile descriptions.


This is a presentation pass on the existing Cerea district, using Three.js.
No content expansion, streaming, spatial index or route/physics rewrite is part
of A. Work packages B and C remain separate, owner-gated work.

## Options and cost boundaries

The owner selected Detailed / Retro 540p after seeing the software-rendered
tradeoff. Picture, scenery, volume, radio and cockpit-motion options are available
in the briefing and pause screens, with native keyboard/mouse controls and
controller-only D-pad/left-stick selection / A cycling. Keyboard movement keys
do not select settings. Tab and arrows edit form controls; Enter/Escape always
start/resume, including from a focused select. Start always starts/resumes. Options persist in
local storage, separately from district selection; a fresh Windows playtest
profile uses defaults. The simulator remains paused while options are changed.

- Sharp: existing display-sized buffer, capped at 1920 px wide. Use this to
  read a small street plate. Perspective, sign placement and text are unchanged.
- Retro 540p (default) / 270p: fixed maximum internal height, preserving aspect
  ratio; nearest-neighbour upscale and a subtle 2×2 ordered dither with 32 levels
  per channel. The pass converts linear scene colour to display colour before
  dithering. HUD and atlas are independent DOM/SVG at display resolution.
- Detailed / Simple: extra façade textures, roofs and props have a single
  scenery switch. Simple retains the base buildings. Both use exactly the same
  clipped collision polygons. All static geometry is merged by material;
  Detailed replaces base building walls rather than drawing over them.
- Cockpit motion: bounded interior-only roll/pitch (under one degree) and
  small wheel vibration, with an exact Off setting. The road camera, compass,
  car position, handling and gear selection are unaffected.
- Sound (superseded by [AUDIO.md](AUDIO.md): new engine, 75% default volume,
  music level and a local music folder): master volume including mute; radio independently off by default.
  An idle/engine triangle oscillator follows speed and gear. A brief square
  tick follows steering rather than supplying turn advice. A sine-note loop
  is the quiet radio bed. Atlas, pause, briefing and results fade the master
  to zero; their simulation clock does not advance. No virtual radio station,
  traffic simulation or new indicator control is introduced.

## Geography, signs and scenery

Four warm façade palettes repeat by 65 m local neighbourhood (since 0.10:
ochre, cream, terracotta and grey stucco; see
[COLOUR_AND_RESOLUTION.md](COLOUR_AND_RESOLUTION.md), which also supersedes the
picture-mode list below with the opt-in High mode). Canvas textures
supply shutters, windows, doors and a small shop frontage; doors remain at
street level. Roofs are low triangular tile facets confined to the triangulated
clipped footprints, including holes. This intentionally stylised roof treatment
does not reconstruct individual real roofs. The sky is a small painted gradient;
the existing 07:00–17:00 sun progression has stronger directional contrast.
There are no shadow maps or extra shadow render passes. The sky is a
screen-space backdrop: its horizon band does not move with camera pitch; this
is an accepted visual limitation for this pass.

Roadside tree/lamp/car/person candidates are deterministic, do not depend on
passengers or objectives, and are rejected near paving, buildings, bays and
signs/plate sightlines. These are static, non-colliding props, including the trees and lamps. Parked
cars stand at the kerb (below) but are not simulated parking; they are scenery
and can be driven through. Since 0.9, taxi stops
show no waiting figures at all; the only taxi passenger outside the car is the
accepted one walking to or from a stopped taxi (see [TAXI.md](../TAXI.md)), so no
figure marks a goal from a distance. Passenger service remains a deliberate stopped action in the named
bay. Harbor retains its handcrafted scenery.

There is no new current-location or goal overlay. Small signs become less
readable at low resolution; Sharp is the explicit fallback, not enlarged arrow
boards or automatic navigation. Mirrors keep their rear cameras, 320×192 render
targets and 10 Hz updates. Both housings remain visible in the new screenshots.

### Pedestrian streets (#95)

OSM `pedestrian` and `living_street` ways stay drivable exactly as before; only their
look changes (`src/world/pedestrianStreets.ts`). They are paved in warm stone
with pale cross-bands every 3 m and no centre dashes, a little below asphalt so a
crossing car street keeps its surface. Where one meets a car street, a pair of
dark bollards stands at the kerbs 6 m in, never across the carriageway. Every 18 m
a terracotta planter sits at one edge. On streets at least 7 m wide, one slot in
three has a small group at the opposite edge: two people facing each other, and
sometimes a third joining from the kerb side. All of them face the middle of their
group. A group is placed or left out as a whole. Placement is deterministic per tile,
avoids buildings, bays and car carriageways, and plans the whole world in about 35 ms.
It stands at least 6 m from every street-name plate and board and 3 m off the line
from each one to the spot it is read from (#147). A tile plans at run time and sees
only its own signs, so the tile tools bake each tile's `nearSigns`: the other tiles'
signs whose clearance reaches the tile or the pedestrian streets it dresses, which can
run past its edge (`src/world/streaming/nearSigns.ts`). A street drawn twice in
OpenStreetMap over the same pair of nodes is dressed once. Paving and bollards show in
both scenery presets; planters and people only with Detailed scenery. None of it is
a collider. The town atlas fills these streets with stone colour and a dashed
centre. Its key lists them only on a town sheet that draws one; the regional map,
and towns such as Cerea, leave them out.

The data has none in Cerea. The 9.9 km of pedestrian streets are in Verona's centre
(Via Giuseppe Mazzini, Corso Porta Borsari, Piazza Bra), Legnago (Via Duomo, Piazza della
Libertà, Piazza Giuseppe Garibaldi) and San Giovanni Lupatoto (Piazza Umberto I). Footways,
steps and paths keep their existing treatment.

### Cars (#94, phase 2)

Parked and traffic cars are built in code by `src/world/CarModels.ts`, in a chunky,
slightly cartoonish style rather than from imported models. There are five generic
1980s body styles: hatchback, saloon, estate, van and a small "bubble" car. Each has
a rounded extruded body with wheel arches, a glasshouse with a door pillar, big
wheels with bright hubcaps, round headlamps, tail lamps and bumpers. Body style and
one of eight faded period paints are picked from a hash of the car's world
position, so a parked car never changes and tiles do not repeat each other. Every
body is 1,076 triangles in 19 parts with seven materials (paint, glass, trim, tyre,
hub and two lamps), which the tile batcher merges by material as before. Traffic
uses the four full-size bodies, squeezed to the 3.8 × 1.55 m footprint it collides
with and merged to one mesh per material. Collisions, traffic behaviour and the
Simple preset (which shows no cars) are unchanged.

Parked cars (#94, phase 4) stand at the kerb, 15 cm outside the carriageway. They are
parallel to the road with the nose in the direction of travel, on the side traffic
keeps to: the right in Italy, the left in London.

Each car's 4.3 × 1.75 m footprint is probed at 15 points: a 5 × 3 grid with every
corner, every edge midpoint and the quarter points of the long edges. The car is left
out if any point touches a carriageway, square, bay, building (with 0.3 m clearance)
or water. `tests/placement.test.ts` puts a small pond, then a small building, on a
quarter point alone and checks that the car is refused.

Since #153 parked cars come in rows, from their own kerbside pass after the trees,
lamps and bystanders (`planKerbCars` in `src/world/Scenery.ts`, settings in
`KERB_CARS`). Residential, tertiary and unclassified streets have places every 6.2 m
along the kerb. Each street name gets a fixed share of them filled (none, about a
third, most or nearly all), so some streets are lined with cars and others are empty,
the same on every load. A junction or dead end keeps 9 m clear on each road into it,
and since #160 so does a corner where the street name changes or the road turns by more
than 35°. Only a gentle bend within one street lets a row carry on past the node.
Cars keep 5.4 m between centres, so rows on neighbouring segments never overlap, and
3 m from every other prop: a car can no longer take a bystander's place. Verona's
centre went from 33 parked cars to 823, and the Veronese composite has about 8,000.

Cars used to stand back on the verge, where buildings often blocked them. Every
roadside prop also keeps out of water on every map. Before #152 only the endless maps
checked, and about 45 planned props (40 in the shipped tiles) stood in the Adige or
other water.

So many cars cannot all be drawn in full, so `src/world/ParkedCars.ts` gives every
car a stand-in: three boxes (body, glasshouse and a dark band for the wheels) in the
car's own colours, up to 36 triangles. The stand-ins of each 64 m cell are merged into
one vertex-coloured mesh, one draw call a cell. Detail is per car: a car within 40 m
of the taxi is drawn in full, and goes back to its stand-in beyond 60 m, so no full
car is ever further than 60 m away. A cell's full cars are merged by material, and a
promoted car's stand-in is hidden by collapsing its triangles. At most three full cars
are built per frame across the whole world, nearest first: streamed tiles share one
budget (#160), refilled once per rendered frame however often the world updates in it,
and spent by the nearest tiles first; the others keep their stand-ins until their turn,
so driving into a full street spreads the work over several frames instead of one
spike. Streamed tiles and the Cerea map both draw cars this way.

Measured on the software renderer at 1280 × 900, driving for 8 s down a lined street
near Piazza Cittadella, median and 95th-percentile frame times match `main`, and the
worst frame is no worse. The branch delivered 3.5–9% fewer frames over the 8 s, inside
the 10% budget. In Node, a parked-car update while driving costs under 2 ms at the
99th percentile and at most 6–8 ms once warm (18 ms on the very first build).

Like all props, parked cars are scenery, not colliders. They are baked into the tile
files, and `tools/replan-props.mjs` refreshes them in place. The map signature leaves
tiles out, so existing saves still load.

### People (#94, phase 3)

Every person is built in code by `src/world/PersonModels.ts`, in the same chunky,
slightly cartoonish style as the cars: a big round head with white eyes, dark
pupils, a nose and a mouth, and a rounded capsule body and limbs with round hands.
A hash of the identity picks one of four skin tones, five hair colours and four
hair styles (short, long, bun, bald), an outfit (trousers, skirt, dress or long
coat) in one of eight tops and five bottoms, and sometimes a cap, a beret or a bag.
It also varies height and build, so the same passenger always looks the same.

Full figures cost about 1,600 triangles, so streamed tiles show them only near the
taxi. The choice is made per tile, not per figure. A tile within 40 m of the car (by
its nearest edge) builds full figures for everyone on it. Past 70 m it frees them
again and shows cheap stand-ins: eight to ten boxes in the same colours, height and
build, with arms standing clear of the body and ending in hands, 96 to 120 triangles
each. Both kinds are merged to one mesh per colour per tile. Small legacy maps draw
full figures throughout.

The walking passenger keeps hip and shoulder joints and swings opposite arms and legs
as they walk to or from the taxi, then stands still to sit down. The seated
passenger in the cockpit folds its legs, and its height alone is capped at the old
figure's 1.42 m head top, so it stays under the roof without getting narrower. Placement, boarding and dropoff are
unchanged, and taxi stops still show no waiting figures.

## Asset provenance

All façade, roof and sky pixels are painted at runtime by project code in
`src/world/Scenery.ts` and `src/world/World.ts`. They use no external images,
fonts or downloads. All sound is synthesized by original code in
`src/presentation/Sound.ts`; there are no recordings, samples or network assets.
No third-party audio/texture licence is needed for these original generated
assets. No project licence or public-domain dedication is assigned here;
licensing decisions remain with the owner.
OSM geography remains under the separate attribution/provenance documented in
`data/README.md`; this presentation pass does not modify the source extract or
its derived JSON. OSM credit remains visible in its own central dashboard space, clear of
controller text and the stopped interaction prompt.

## Reproducing the desktop measurement

Use Node >=22.12, `npm ci`, `npm run desktop:setup`, `npm run build`, Xvfb and
xfwm4. Run one measurement at a time, without a build or tests running alongside:

```sh
xvfb-run -a sh -c 'xfwm4 --compositor=off >/tmp/cerea-profile-wm.log 2>&1 & node desktop/profile.mjs default'
xvfb-run -a sh -c 'xfwm4 --compositor=off >/tmp/cerea-profile-wm.log 2>&1 & CEREA_PICTURE=sharp node desktop/profile.mjs detailed-sharp'
xvfb-run -a sh -c 'xfwm4 --compositor=off >/tmp/cerea-profile-wm.log 2>&1 & CEREA_PICTURE=sharp CEREA_DETAIL=false node desktop/profile.mjs simple-sharp'
```

Each run owns a fresh temporary Electron profile, starts at Municipio, waits
2 seconds, discards 30 animation frames, and records 120 requestAnimationFrame
intervals (median and p95). It records the GPU, viewport and internal buffer,
saves a screenshot/JSON in ignored `test-results/`, and closes only its own
app/profile. These are delivered frame intervals, including compositor and
mirror work, rather than GPU timer queries or isolated simulation timings.
The screenshot call occurs after sampling. No map or goal state is exposed by
the profiler. The old main build can use the same script with no picture options.

Measurements and validation are recorded below. The initial
working budget was at most 10% median frame-time growth; the selected default
must remain below that bound in this setup. Sharp/Detailed is an optional higher
cost mode, not a claim of equal rendering work at equal cost. These Linux
SwiftShader numbers do not predict a physical Windows GPU's performance.

## Known limits / manual follow-up

Physical controller mapping, actual Windows launch/play, audio listening and
GPU frame times remain manual checks for this PR. The automated controller is
standard-mapped simulated input. Browser audio may need a click or key press.
The loop is intentionally sparse, and pedestrians and parked cars do not move.
Small street plates are not promised legible at a distance in 270p; select
Sharp and use the existing look controls. Buildings still all load at startup;
this pass does not solve the multi-town architecture.

## Recorded measurements — 2026-10-26

Node 24.21.0, Electron 45.0.0 / Chromium 156, Linux/Xvfb/xfwm4, ANGLE Vulkan
SwiftShader (Subzero), 1280×900 viewport. Measurements ran serially. This is a
software GPU, not a Windows hardware benchmark. The baseline was measured both
before changes and again from an isolated archive of
`origin/main` at `4c3479c2a505d874e7199d1ec43eb33f911e7f61`; both gave 166.7 ms
median / 183.4 ms p95. The archive and its temporary profile were removed.

| Build / picture | Internal buffer | Median frame ms | p95 frame ms |
| --- | --- | ---: | ---: |
| v0.6.1 main, Sharp | 1280×900 | 166.7 | 183.4 |
| A default, Detailed / Retro 540p | 768×540 | 83.3 | 116.7 |
| A optional Detailed / Sharp | 1280×900 | 216.7 | 250.0 |

The chosen default reduces delivered median frame time by about 50%, meeting
the provisional ≤10% growth budget by deliberately shading fewer pixels.
Detailed/Sharp costs about 30% more than old main at the same resolution; it
is not covered by the default's budget claim. Earlier development samples
were 250 ms for Detailed/Sharp and 116.7 ms for Detailed/540p; an initial 350 ms
sample overlapped tests and is excluded. Final default was repeated at 83.3 ms.
These are short stationary samples rather than claims about a whole driving
route, loading time, CPU stage timing or ten-town scalability.

Ignored evidence: `test-results/baseline-repeat.{json,png}`,
`final-default.{json,png}` and `final-sharp.{json,png}`. The desktop suite also
refreshes `cerea-briefing.png`, `cerea-driving.png`, `cerea-atlas.png`,
`atlas-cordioli-detail.png`, `cerea-retro-270p.png`, `cerea-settings.png`, and
`cerea-sharp-mirrors.png`. Re-run the suite/profiler to regenerate evidence in
an independent checkout; none of these generated artifacts is tracked.

## Validation

On the final code: `npm ci` (0 vulnerabilities), `npm test` (55 passing),
`npm run build` (source and tests type-check; existing >500 kB bundle advisory),
and the required command below all passed:

```sh
xvfb-run -a sh -c 'xfwm4 --compositor=off >/tmp/cerea-review-wm.log 2>&1 & npm run test:desktop'
```

All four Electron scenarios passed together (about 113 seconds), including
new settings/retro/mirror/layout coverage. The first sandboxed Electron launch
failed; desktop checks required desktop process permissions. During development,
a new test's one-frame settings-visibility assumption and its missing retro
renderer boundary stub were corrected; final suites have no failed or skipped
automated checks. Actual Windows launch/gameplay, physical controllers and audio
listening remain manual, unperformed checks for this PR. No review was started.

Review follow-up validation supersedes the counts above: 57 unit tests and all
five Electron scenarios pass (about 131 seconds), including a throwing storage
property getter, focused-select Enter/Escape, W/S/arrow movement followed by
Enter, the main Cerea scenario at default 540p and credit/prompt/dashboard
separation at four window sizes. Clean install (0 vulnerabilities), type-check,
build and diff checks pass; the existing bundle-size advisory remains. The
initial sandboxed clean install hit esbuild EPERM; it succeeded with subprocess
permissions. Historical rendering samples above were not repeated because this
follow-up does not alter scene geometry, resolution or shaders.

# Cerea Vice — driving and navigation prototype

[Play in your browser](https://diegoami.github.io/cerea-vice/) ·
[Illustrated player guide](https://diegoami.github.io/home/guides/cerea-vice/)

[Game vision](VISION.md) defines the direction and scope. [Loadable districts](MAPS.md) describes the map format, sources and the new real-place pilot.

The default **Veronese world** is one continuous real-place map. Work a
continuous day/night [taxi service](TAXI.md), choose local or inter-town fares, collect passengers
and find their destinations using street signs, landmarks and the stopped-only atlas.
There is no closing time. Rest for 8 hours from the pause menu when stopped with no passenger; normal pause and atlas reading stop time.
The game loads its assets locally and runs offline.

## Default world

**Veronese world** joins Cerea, Legnago, Bovolone, Sanguinetto, Nogara, Casaleone,
Verona centro–Borgo Roma, San Giovanni Lupatoto and Oppeano in one continuous map.
Fresh games start at a random town landmark. One fare list mixes local trips with
inter-town jobs, which include an extra €12 plus distance pay. Passengers and saved
shifts can cross the old region boundary. Older maps are hidden from normal selection;
explicit legacy URLs/launcher IDs and their existing save slots remain available.
The demo alone jumps to another town after three paid jobs. See
[driving analysis and measurements](docs/BOT_DRIVING.md).

## Creating and choosing maps

The chooser now includes **London Westminster**, a small real-street pilot with
Elizabeth Tower, Westminster Abbey and Westminster City Hall. Veronese remains
the default. See [the local/cloud map-authoring workflow](docs/MAP_WORKFLOW.md)
for creating and registering maps from other parts of the world through a PR.

## Opening

Launch opens a disposable autonomous drive with the normal dashboard and a small **Start**
button. The bot requests fares, collects passengers and earns money using ordinary driving
and service rules. It continues through day and night and never resets on a timer.
The demo uses High picture mode for readable signs (within display/4K/GPU limits);
normal play keeps your saved picture preference. Town-direction boards group several
destinations at crossings, while street names remain on small plates.
**Start** freezes it for rules and current controls. **Begin game** discards the demo and starts
fresh once held controls are released. The instructions retain settings
and **Continue saved game**; the demo never saves or changes your dispatch history.
World selection appears above the rules and controls. Use the controller D-pad or left stick to
highlight a world or Begin game, and A to confirm. Keyboard left/right and Enter
also work. Changing worlds returns directly to
its frozen rules screen; it never puts the bot back in control. Begin game remains
a separate confirmation.
The driving header shows only the current goal’s landmark, town and street, with earnings
beside the clock. Taxi-radio updates stay brief at stops and disappear in motion. The
demo badge reads `DEMO  MODE`.
Navigate opening choices with arrow keys, controller D-pad or left stick; Enter / A
confirms. Scroll the instructions with Page Up/Down, the wheel, touch swipe or the
controller's right stick. Atlas arrows move its crosshair or highlight street-index
entries; Enter / A looks up the selected street without moving your position marker.
Driving supports keyboard/mouse and standard controllers; touch is for menus.
**First local fare** is an optional pilot start beside Begin game: Cerea in
daylight, stopped where a passenger is waiting, with normal dispatch still
available. The pause menu shows a playtest record comparing either opening's time
to first boarding and payment. See [the pilot](docs/FIRST_FARE_PILOT.md).
Use `npm run test:browser` for the production browser opening and
`npm run test:windows-opening` on WSL/Windows for a disposable native Windows check.
See [opening implementation and checks](docs/OPENING.md).

## Run

Prerequisites: **Node.js 22.12+** (Node 24 also works), npm, and a desktop browser with WebGL 2. **Python 3** is also required for the release-archive checks in `npm test` and for `npm run release:win`. A graphical editor, backend, account, and external assets are not required.

```sh
npm install
npm run dev
```

Open `http://localhost:5173`. In a cloud workspace, forward port **5173** and open its browser preview. Vite binds to `127.0.0.1` and checks hostnames by default. For a remote preview, explicitly bind all interfaces and allow the exact gateway hostname: `CEREA_ALLOWED_HOSTS=your-preview.example npm run dev -- --host 0.0.0.0`. The same opt-in applies to `npm run preview`. Its port is fixed at 5173, so it will report an occupied port rather than silently switching away from the preview. Use the forwarded HTTPS URL for controller access; localhost also supports it.

```sh
npm run build       # TypeScript checks (source and tests) and production build → dist/
npm run preview     # Serve the production build on port 4173
npm test            # Input, navigation, parking, driving, and mission checks
```

The project uses a project-local npm cache because some cloud workspaces have an unwritable home directory. Both the cache and `node_modules` are ignored by Git. The production build is a static site; deploy the contents of `dist/` to any static host. A subdirectory deployment may require Vite's `base` option.

## Windows desktop client (including builds made in WSL)

Build and launch the Windows x64 client from WSL:

```sh
npm run desktop:win
```

This rebuilds the Windows package, copies it to a fresh local Windows temporary folder and opens Cerea Centro. Each playtest launch checks that a game window opens. The bundle is temporary; saves, presentation settings and control bindings persist in `%LOCALAPPDATA%\CereaVice\profile`. The command remains attached until you close that game window, then removes its temporary bundle. A portable Windows copy uses the same durable profile. Failed startup also cleans up its own copy; cleanup failures report the retained path. To package without launching:

```sh
npm ci
npm run desktop:package:win
```

The complete application is in `release/Cerea Vice-win32-x64/`. Copy that whole folder to a local Windows directory, open it in Windows Explorer, and run **cerea-vice.exe**. Keep all files in the folder together; copying the executable alone will not work. Launching a local Windows copy also avoids WSL network-path launch problems. The packaged game runs offline and requires neither Node.js nor a Vite server on the player's machine. This is an unsigned portable development build, without an installer or automatic updates.

To find the folder's Windows path from WSL:

```sh
wslpath -w "$PWD/release/Cerea Vice-win32-x64"
```

Connect the controller to **Windows**, then press a button in the game window. A standard Xbox-style or PlayStation controller mapped by Chromium works through the existing Gamepad API. The briefing and pause screens show connection status. Unplugging a detected controller pauses the drive; reconnect and press A / Cross or Enter to resume. Reconnecting alone does not resume the drive. Start / Options can begin, pause, and resume the drive. F11 or Alt+Enter toggles fullscreen; close the window or use Alt+F4 to quit on Windows.

For local development on a native desktop OS, `npm run desktop` builds and launches the app; `npm run desktop:package` packages for that host OS. Running these commands inside WSL creates or launches a **Linux** app; use `desktop:package:win` for Windows. The desktop shell loads only bundled game assets through a secure custom origin, with renderer Node access disabled and sandboxing enabled.

Desktop verification uses simulated standard controller input:

```sh
npm test
npm run test:desktop                  # On a graphical desktop
# Headless Linux with Xvfb and an installed window manager:
xvfb-run -a sh -c 'xfwm4 --compositor=off & npm run test:desktop'
```

The desktop smoke test covers offline startup, sandbox settings, controller-only start/driving, steering, handbraking, directions, atlas pages and moving-access rejection, frozen reading time, mission reminders, disconnect/pause/reconnect, keyboard fallback, fullscreen, and that menu, HUD, atlas and result text fits every supported window size and picture mode. The Windows x64 bundle has also been launched successfully on the Windows host from a local Windows directory. Physical controller testing and full Windows gameplay validation remain separate checks.

## Release candidate

The next portable playtest is **0.14.0-rc.1**. See
[release notes](docs/releases/0.14.0-rc.1.md) for what changed, saves and
remaining playtest checks. It is built from `main` at the milestone candidate and,
when a milestone review is run, tagged at exactly the reviewed commit
(`docs/milestone-review.md`). The previous candidate's notes remain in
[0.13.0-rc.3](docs/releases/0.13.0-rc.3.md).

From a clean, committed checkout in WSL/Linux with Node 22.12+, Python 3 and
`npm ci` completed:

```sh
npm run release:win
```

This rebuilds the Windows app and writes a portable ZIP, `release-info.json`,
release notes and `SHA256SUMS.txt` under `release/v0.14.0-rc.1/`. The ZIP has one
versioned root folder and contains the entire offline app. The source commit
and hashes of all bundled files are recorded. Changed source must be committed
first; using a different commit for an existing version requires a new version.
Generated bundles stay out of git. This command prepares local artifacts; the
GitHub release is created separately as a draft for review.

Verify the downloaded files on WSL/Linux with `sha256sum -c SHA256SUMS.txt`.
On Windows, `Get-FileHash .\Cerea-Vice-0.14.0-rc.1-win32-x64.zip -Algorithm SHA256`
prints the ZIP hash for comparison with the checksums file. Extract all files
before opening `cerea-vice.exe`.

## Saves and dispatch

You drive freely until you ask for work; dispatch never offers a fare by
itself. At a full stop, press **Request fares** (**D-pad down / O** by default)
to read up to four fares with pickup, destination, estimated distances for both
legs, and guaranteed payment. Pickup distance is measured when dispatch issues the list. Up / down selects, **A / Enter** accepts, **B / Backspace**
closes the list without accepting, and **Y / N** asks for a new list without a
penalty. Reading the list pauses time. A closed list is kept, unchanged, until
you accept a fare or ask for a new one. **Start / Escape** opens the pause menu,
including **Save shift**, **Continue saved shift** and **Main screen**. Main
screen returns directly to the briefing, where you can choose another district. It asks
for a second press first, says whether progress since your last save would be
lost, and never touches the manual save. Resuming cancels it.

There is one manual save per district. Continue restores the car, gear, clocks,
earnings, free driving or the accepted ride, the fare list, a passenger still
walking to the taxi, and your atlas knowledge, and leaves the game paused.
0.8 saves still load (a pending offer becomes a one-fare list). Continue does not replace your atlas estimate with the car's real position.
A new shift keeps the saved shift until you explicitly save again. Browser saves
stay in that browser's local site storage; Windows saves survive closing the
app, removing the temporary bundle and launching a new build. A changed map
may make an old save incompatible; failures are reported without replacing it.

Choose **Change controls** from the briefing or pause menu to remap driving
keys and controller buttons, including **L3 for forward/reverse** and
**Request fares**. Select a
binding, press a new key/button, and resolve any reported conflict. Escape
cancels capture; Start cancels controller capture. Restore defaults is always
available with the fixed menu controls. Sticks retain steering/look axes. The
atlas, fare list and menus keep fixed controls, listed under the remappable
bindings. Change controls is the one place that lists every key and button: the
briefing, fare list, pause screen and atlas describe actions only (#93). The one
exception is the stopped prompt, which puts a small, dimmed cap before each
command (#150): the bound key, or the bound button once a controller was the
last thing used. It follows remapping at once and shows keys whenever the
controller is unavailable. Settings persist independently of shift saves.

## Controls

Driving defaults are shown below; use **Change controls** to customize them.

| Action                             | Standard controller   | Keyboard                     |
| ---------------------------------- | --------------------- | ---------------------------- |
| Steer                              | Left stick            | A / D or left / right arrows |
| Accelerate                         | Right trigger         | W or up arrow                |
| Brake only                       | Left trigger          | S or down arrow              |
| Forward / reverse (fully stopped)  | B / Circle by default; L3 selectable | R by default |
| Handbrake                          | X / Square (west face button)  | Space                        |
| Look around                        | Right stick           | Click windshield, move mouse |
| Look forward                       | Right stick press (R3) | C                            |
| Glance left / right                | LB / RB               | Q / E                        |
| Confirm / passenger pickup / dropoff / retry            | A / Cross (south face button) | Enter                   |
| Request fares / show the fare list (while stopped) | D-pad down by default | O by default            |
| Fare list: choose / accept               | D-pad / left stick, A / Cross | Up / down or W / S, Enter |
| Fare list: new list / close              | Y / Triangle, B / Circle | N, Backspace              |
| Open / close atlas (while stopped) | Y / Triangle          | T                            |
| Atlas zoom (atlas only)             | RT / LT               | Mouse wheel / + / −          |
| Pan atlas                          | Right stick           | Drag map / I J K L           |
| Atlas overview                     | R3                    | Home / Overview button       |
| Turn atlas page                    | LB / RB               | Q / E                        |
| Move atlas crosshair               | Left stick / D-pad    | WASD / arrow keys            |
| Mark estimated position            | A / Cross             | Enter / click map            |
| Ask for information (road or atlas) | View / Select (PS Share) | F / information button       |
| Erase atlas marker                 | X / Square            | Delete                       |
| Close atlas                        | B / Circle            | Escape                       |
| Repeat mission and time remaining  | D-pad up              | Tab or M                     |
| Radio: next track (music folder, driving) | D-pad right by default | V by default          |
| Volume, mute, radio on/off, source, music level, choose folder, previous/next track | Picture & Sound (briefing or pause) | Picture & Sound |
| Pause / resume                     | Start / Options                 | Escape or P                  |

Connect a controller and press a button so the browser exposes it. The game selects the first connected controller with the browser's `standard` mapping; equivalent PlayStation face buttons work through that mapping. A 16% stick deadzone suppresses drift. Keyboard remains available while a controller is connected. Embedded previews may block the browser Gamepad API; the game falls back to keyboard controls instead of failing to render. Open the preview in a new browser tab to use a controller if the embedded view restricts it. There are no touch controls.

## Looking around

Move the **right stick** to look around independently of steering, including a full 360-degree turn. Release the stick to smoothly return to the forward view. Mouse look returns after 0.4 seconds without movement. Press **R3** or **C** to recenter immediately. Keyboard and mouse players click the windshield to capture the mouse, then move it freely; the pointer is not limited by screen edges. **Escape** releases the mouse and pauses. Opening the atlas also releases the mouse, so its map and buttons remain usable. Mouse capture is never required for controller looking.

The compass continues to show the car’s heading while you look around. LB / RB or Q / E still provide quick held glances. Information uses **View / Select (PS Share)** or **F** both on the road and in the atlas; R3 is reserved for recentering the view.

## Taxi mode

Stop anywhere and press **Request fares** to choose a ride from the fare list. Then stop in the pickup area and press **A / Cross / Enter**; the passenger walks to the taxi and sits beside you, and the taxi is held for those few seconds. At the destination, the same control completes the fare and you return to free driving. The shift clock runs while you drive freely. The HUD shows passenger, destination, street, shift clock, earnings and the active speed bonus. See [TAXI.md](TAXI.md) for the scoring rules and destination list.

## How to play Harbor District

- Begin in the Harbor lay-by, facing east. Turn gently left to join Harbor Road. Slow down for junctions; holding the handbrake stops quickly. LT / S only brakes, in either direction. At a settled full stop, release the accelerator and press B / Circle or R to switch D (forward) / R (reverse). RT / W accelerates in the selected gear; the dashboard shows it even while stopped.
- Head toward East Quay in the northeast. The Blue Hotel is the tall blue building outside the eastern loop. Its marked forecourt is on the east side of the road.
- Stop **anywhere**, hold still for 0.45 seconds, then press View / Select or F to ask for a short direction hint. Requests while moving only explain that you must stop. No route graphics are created.
- Four marked **P** zones are legal: Harbor lay-by, Market stopping bay, Water Tower lay-by, and Blue Hotel forecourt. A full stop elsewhere is tracked as unsafe, but you may still ask for help there.
- Reach the hotel forecourt and stop fully before the three-minute deadline for success. If time expires, continue driving: stopping at the hotel produces a late-arrival result. Results show elapsed arrival time, unsafe stops, collisions, and direction requests broken down into legal and unsafe stops. Repeated requests at the same stop count separately; rejected moving requests do not count. Retry starts a fresh drive.
- Repeat the objective and time remaining at any speed with D-pad up, Tab, or M. A mission reminder does not request directions or add to the request count.
- Pausing or leaving the browser window freezes the simulation and timer. Resume explicitly when returning.

## Paper atlas

Stop fully for 0.45 seconds, then press **T** or **Y / Triangle** to open the atlas anywhere, including outside a marked parking bay. Requests while moving explain how to stop first. The car and mission timer freeze while reading; closing the atlas resumes the drive.

Continuous-service maps have **Regional map** and **Town map** views. Opening the atlas shows the town you are in, or the region when you are between towns. This supplies broad town context; the position marker still records only information you requested or an estimate you placed. The regional view shows towns and connecting roads. Town detail draws local streets, landmarks, water, railway and stopping bays. Both use the game's checked-in geography and work without an online map service.

Zoom from **1× to 8×** with **RT / LT**, the **mouse wheel**, **+ / −**, or the buttons. On continuous maps, buttons and keys double or halve the scale and the triggers zoom faster. Pan with the **right stick**, **I J K L**, or **dragging**. Dragging past a town edge continues into the regional map; it does not hit the old quadrant boundary. **R3 / Home / Regional map** opens the regional overview. Select a town by clicking its area, or move the crosshair with the left stick / D-pad / arrows and press **A / Enter**. Between towns, A / Enter places your deliberate estimate. A drag never places a marker.

The place index shows local places and streets while reading a town map, with town and grid references. The regional index also supports lookup across towns. Use **arrows**, **left stick / D-pad**, **right stick up/down** or **I / K** to select a street, then **A / Enter** to open it. Mouse users can click the street name. Lookup changes the view and crosshair while keeping the position marker fixed. An accepted fare's destination appears in the index; the map keeps its ordinary printed geography. Taxi and bonus timers stay paused, and held zoom triggers must be released before driving resumes.

Legacy fixture maps retain their district maps and, where needed, overlapping detail quadrants. Their street-detail tiers and page turns remain available through the original controls. Continuous-service maps open their current-town view each time; map/index switches retain the view while reading.

Use **LB / RB** or **Q / E** to change pages. The page tabs also work with the mouse. Close with **B / Circle**, **T**, **Y / Triangle**, **Escape**, or the close button; **Start** also returns to the road. Driving inputs are ignored while reading. Switching away from the window or disconnecting the controller closes the atlas into the pause screen, requiring an explicit resume.

The atlas marker changes only when you **successfully ask for information while stopped**, or **move it yourself** to where you think you are. Simply driving, parking in a bay, opening the atlas or repeating the mission reminder does not update it. Rejected requests while moving do not update it either. Information can be requested at any settled stop, including outside a legal bay.

A successful View / Select or F information request records that position as a snapshot, labelled **Last information received**. While the atlas is open, press **F**, **View / Select (PS Share)**, or its **Ask for information** button. The directions appear beside the map, the marker updates, and the car and timer stay paused. A / Enter places a manual estimate in town detail or between towns; over a town in the regional view it opens that town. Manual placement is labelled **Your estimated position**, which can be wrong. To place an estimate, click the map or move the crosshair with the left stick / D-pad / WASD / arrow keys and press A / Cross / Enter. A new placement moves the existing marker; X / Square / Delete erases it; Backspace does not. The marker remains fixed until the next successful information request or manual change. A fresh continuous game starts without a position marker; legacy Cerea and Harbor fixtures retain their given starting markers. It never follows the car or creates a route line.

## Harbor District

For the Cerea pilot and data sources, see [MAPS.md](MAPS.md).

The handcrafted 160 × 160 metre road grid has a perimeter loop, four T-junctions, and a four-way Central Crossroads. Roads are Harbor Road (south), Tower Lane (north), Market Street (west and central east–west), Central Avenue (central north–south), and East Quay (east). North is world −Z, east is +X. The district is deterministic and uses no random generation.

Every junction approach has a roadside direction board showing left, straight, or right arrows for the onward streets, with nearby landmarks below the street names. Arrows face the approaching driver; the backs of these boards are blank.

Three signed areas provide additional orientation: Harbor Ward in the southwest, Old Town to the north and centre, and Waterfront along the east. Tower Lane crosses a small canal bridge; the southern part of Market Street crosses an unused harbor railway spur. These are fixed environmental cues, with no train, signal, or bridge simulation. Direction hints include the current area. The Blue Hotel is in Waterfront.

## Architecture

```text
src/
  main.ts                     Entry point and WebGL fallback
  game/Game.ts                Render loop, fixed simulation steps, screen states
  driving/
    Car.ts                    Arcade acceleration, steering, reverse, collisions
    CockpitCamera.ts          Full-circle stick/mouse look, pitch and quick glances
  input/Input.ts              Keyboard + Gamepad API → abstract Actions
  navigation/
    Navigation.ts             Compass, nearest road, graph search, textual hints
    Parking.ts                Settled stop detection, legal zones, unsafe count
  mission/Mission.ts          Deadline, active/overdue/success/late states
  world/
    district.ts               Explicit district context, validation and indexes
    builders.ts               Reusable primitive buildings and local text signs
    World.ts                  Data-driven Cerea roads, footprints and landmarks
    HarborWorld.ts            Original handcrafted Harbor scenery
    schema.ts                 Loadable district format
    load.ts                   District registry, local JSON loading and selection
  ui/
    Hud.ts                    Compass, mission, dashboard, briefing/pause/results
    Atlas.ts                  Printed map and place index, without live tracking
    style.css                 Responsive overlay and cockpit presentation
tests/
  input.test.ts               Device mapping, analog inputs, action edges
  systems.test.ts             Topology, hints, stops, deadlines, driving route
```

`createGame(context)` binds the systems to an explicit District instance; the car consumes only `Actions`, with no keyboard or controller knowledge. Navigation and mission logic use plain positions, not Three.js objects. World data defines the roads used for both geometry and routing. Indexed nearest-road queries and directed heap Dijkstra route via the nearest road projection to the selected destination, then describes the next junction and compass direction. Cerea routes honour imported one-way tags; the original Harbor wording is preserved for that district. Heading is included and a safe turnaround is suggested when facing away. No raw coordinates are displayed to the player.

The only runtime dependency is **Three.js**. Vite, TypeScript, Three.js type declarations, and `tsx` (for tests) are development tools. Text signs are generated on local canvases; no network assets, external fonts, realistic textures, or asset pipeline are used. Default rendering uses 540p with nearest-neighbour upscale and light dithering. Sharp uses native/HiDPI resolution capped at 1920 internal horizontal pixels, antialiasing and filtered sign textures for small street-name plates; the opt-in High mode lifts that cap to 3840×2160 (see [docs/COLOUR_AND_RESOLUTION.md](docs/COLOUR_AND_RESOLUTION.md)). Flat materials, simple lighting and distance fog retain the economical retro presentation.

## Phase 1 assumptions and limits

- Metres and km/h are approximate arcade units. A 60 Hz fixed simulation handles forward/reverse speed, smoothed steering, drag, and handbraking. It is not a physical vehicle model. **Top speed → No limit** (the default) lets full throttle keep gaining speed on paved roads; acceleration below about 54 km/h is unchanged, part throttle settles at a steady speed, and the car moves in half-metre steps so it cannot pass through walls. **Normal (72 km/h)** restores the original limit. Reverse and driving off the road keep their low limits, and leaving the road fast brakes hard.
- Buildings, the tower, pumps, trees, and bridge guardrails use simple expanded rectangles for collision response. District boundaries are solid. Signs and canopy supports are decorative. Grass is driveable at reduced speed; sidewalks are forgiving. The bridge stays level with the road, so no vertical vehicle simulation is needed. No road-rule enforcement or traffic exists.
- A vehicle's centre must be at least 1.1 metres inside a marked bay to count as legally parked or arrived. Direction requests need exact zero speed, followed by the brief settling interval. Coasting eventually settles; the handbrake is faster.
- Unsafe stops count once per stopped episode after the car has moved above 1 m/s. Impact counting has a cooldown so one contact does not inflate the count every frame. These are feedback metrics, with no extra penalties.
- The deadline measures active simulation time. Hidden windows pause, and a frame delay contributes at most 0.1 seconds to avoid unstable catch-up after a stalled browser.
- The view supports full 360-degree horizontal looking with the controller right stick or captured mouse, bounded vertical looking and held left/right glances. The car has a 3D interior with a rotating three-spoke steering wheel, analog and digital speed indicators, D/R selector, dashboard, seats and working side mirrors. Mirror views update at 10 Hz. Cerea has clothed waiting people at taxi stops. Boarding moves the active passenger from the pavement into the adjacent seat; dropoff clears the seat.
- Manual Save/Continue preserves drive and taxi-shift progress, markers, earnings and dispatch locally, without a backend. A reload starts at the briefing, where Continue restores the saved state paused.
- Automated controller checks use simulated standard gamepad input. Browser and operating-system mappings still warrant testing on a physical controller before a public playtest.

## Next steps

See the [tentative development roadmap](ROADMAP.md) for milestones and playable checkpoints leading to the [game vision](VISION.md).

1. Playtest the taxi shift: pickup/dropoff clarity, route variety, shift pace and bonuses.
2. Tune the expanded district from driving and sign feedback.
3. Add a distinct “Where am I?” request if it improves navigation help.

## Reviews

Reviews are run by the owner by hand, with any agent and model: optional reviews
of individual PRs ([brief](docs/review-pr.md)) and a milestone review before each
release tag ([process](docs/milestone-review.md)). The ready-to-paste prompts are in
[review prompts](docs/review-prompts.md). The earlier review workflow is kept as
[history](docs/EXTERNAL_REVIEW.md).

## Picture, sound and comfort

The briefing and pause screens have **Picture & Sound** controls. The default
is **Detailed scenery / Retro 540p**, chosen for the richer appearance and lower
measured software-rendering cost. **Picture** offers, from lightest to most
demanding, **Retro 270p**, **Retro 540p**, **Sharp** (display resolution up to
1920 px wide, for reading small street plates) and **High (to 4K)** (every
display/HiDPI pixel up to 3840×2160, for capable graphics cards). A line under
the choice explains it and shows the picture size actually drawn for the
current window, e.g. `Drawing 960×540 for a 1280×720 window`. High is never
chosen automatically; pick Sharp or Retro again if driving stutters. Both
retro modes use nearest-neighbour scaling and a light ordered dither.
HUD text and the atlas stay at display resolution in every mode. Side mirrors
retain their 320×192 views at 10 Hz before the selected picture treatment.

Use **Tab / arrows** or the mouse to edit form controls, or **controller
D-pad / left stick up/down** to select a setting
and **A / Cross** to cycle it. **Start / Options** drives/resumes regardless of
the selected setting. **Enter / Escape** always starts/resumes on keyboard,
even with a select focused; W/S and arrow keys outside the panel do not select
settings. **A** starts normally before selecting a controller setting. Options
are saved locally and survive Windows playtest launches. Action buttons such as
Save and Change controls use Space to activate the focused button.
Enter, Escape and P resume even when a settings action has focus.

**Simple scenery** hides the extra façades, tiled roof facets and decorative
props. Detailed scenery uses locally painted shutters, windows, ground-floor
shop doors, ochre, cream, terracotta and grey-stucco neighbourhood colours,
trees, lamps and parked cars. These
are visual scenery, without new collisions or traffic. Taxi stops show no
waiting figures; only an accepted passenger walks to the stopped taxi. Harbor keeps its
handcrafted scenery; picture, sound and motion options work there too.

The synthesized engine follows speed, throttle and the selected gear; braking,
road rumble and reverse have their own sounds, and selecting forward/reverse
clunks. A quiet steering-linked tick suggests an indicator; it supplies no
navigation advice and does not introduce a new turn-signal control. **Volume**
defaults to 75%; changing it plays a short check tone. **Volume → Mute**
silences everything; sound and music fade out in the atlas, pause and other
inactive screens. The dashboard always shows the sound level, mute or a blocked
audio device, and the radio. Browsers may require a click or key press to
unlock audio; the desktop app does not, including a controller-only start.

The optional **Radio** (off by default) plays a built-in synthesized tune or, in
the desktop app, **your own music folder**: choose it with **Choose music
folder…**. The choice is remembered across relaunches; MP3, OGG/Opus, WAV, FLAC,
M4A/AAC and WebM files play, entirely offline. **Music level** is separate from
Volume, and music ducks slightly while you accelerate. Previous/next track are on
the settings screen; next track is also bound while driving (**V / D-pad right**
by default, remappable). See [sound and radio](docs/AUDIO.md) for the design,
defaults, folder security model and a listening checklist.
**Top speed** chooses between no limit and the original 72 km/h.
**Cockpit motion → Off** disables the subtle interior roll/pitch
and wheel vibration; physics, camera heading and compass are unaffected.
All textures and built-in sound are generated locally; see [presentation notes](docs/PRESENTATION.md). No music is bundled.

## Scalability diagnostics

District systems now bind to an explicit world context instead of mutable
active-map imports. Conservative spatial indexes speed up paving, collision,
nearest-road and sign-clearance queries; directed route paths and fares retain
their original results. A local rendering frame keeps GPU coordinates small,
without changing atlas or simulation coordinates. See [architecture, measured
CPU speedups and limits](docs/SCALABILITY.md).

Profiling is off by default. In a browser, add `?profile=1` before the district
hash; for native Electron use `electron . --profile` after building, or
`npm run desktop -- --profile`. The overlay reports only mean/max CPU timings
and counts for physics, nearest-road, route search and render submission.
It supplies no location, destination or navigation information. Run
`node --import tsx tools/profile-world.mjs B-cpu` for reproducible CPU workloads,
or the documented Electron profiler for delivered frame intervals. Real Windows
GPU/controller gameplay checks remain separate manual checks.

## Tiled outskirts prototype

**Cerea outskirts prototype** is a separate briefing choice: real Cerea plus a
clearly fictional test road and hamlet. It tests offline 250 m render tiles,
load/unload behaviour, coarse region routing and a longer taxi journey. The
added countryside is not real-world geography. Cerea Centro remains the default.

From WSL, build and launch that choice with:

```sh
npm run desktop:win -- cerea-outskirts
```

The prototype begins with a passenger at Municipio wanting the test hamlet,
then a return ride. Controls, stopped atlas/information, marker knowledge,
07:00–17:00 accounting and speed bonuses work as before. If nearby scenery is
still loading, simulation time pauses. Transient read errors retry automatically;
stalled reads time out and retry too. Persistent failures suggest restarting
the application. A recovered load keeps
your trip and pause state. All data is bundled locally.

See [prototype scope, reproduction, measurements and ten-town limits](docs/TILED_PROTOTYPE.md).
The experiment streams rendering, while logical collision/atlas data remain
resident. It is not yet a production multi-town world.

## GitHub Pages

The workflow tests and builds the existing browser game with
`npm run build -- --base=/cerea-vice/`, then publishes only `dist/`.
Choose **GitHub Actions** in Settings → Pages. Pull requests build and test;
main-branch changes deploy. No map data, signatures or game rules are changed.
The browser mirror keeps its own local saves and settings; it does not import
the desktop profile. A desktop browser with WebGL 2 is recommended.

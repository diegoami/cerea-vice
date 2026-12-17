# First local fare pilot (#135)

An optional opening for the Veronese world, offered beside **Begin game** on the
briefing. It tests whether a newcomer reaches a paid fare sooner, and whether a
second trip past the same landmark produces "I know where I am", compared with
the normal random-landmark opening.

This is one hand-checked pair in one town. Do not author other towns until the
playtest results below have been reported.

## What the player gets

- **Start:** Cerea, 10:00 (full daylight), stopped in Sosta Biblioteca, facing west
  along Viale della Vittoria. The dashboard says Giulia is waiting at this stop for a
  ride to Cinema Principe. Nothing opens by itself.
- **First fare:** the player requests fares as usual (O / D-pad down). Giulia's
  job leads the list, quoted with no collection supplement. The other three entries
  are normal dispatch, including the inter-town jobs. Accepting, boarding and
  dropoff use the ordinary passenger-service control (Enter / A).
- **Return fare:** after Giulia pays at Cinema Principe, the notice says Paolo is
  waiting at this stop too. His job, Cinema Principe → Scuola Olga Visentini, leads
  the next list.
- **Normal play throughout:** free driving, the atlas, information requests, saving
  and the rest of the list work as usual. Choosing any other job ends the pilot,
  because that is choosing normal dispatch. Lists issued outside Cerea do not
  include the pilot passenger. *New list* keeps the waiting passenger first.
  After the return fare the session is ordinary continuous service.

| | Route | Distance | Landmark pass |
| --- | --- | --- | --- |
| Giulia | Biblioteca → Viale della Vittoria → Via Trieste → Via Mazzini → Via Roma → Cinema Principe | 500 m | San Zeno's north side, heading west, church on the left |
| Paolo | Cinema Principe → Via Roma → Via Venticinque Aprile → Via Paride → Via Cordioli → Scuola Olga Visentini | 458 m | San Zeno's south side, heading east, church on the left |

San Zeno in Santa Maria Assunta (22 m) is the tallest landmark in Cerea, and
neither ride starts or ends there. The return job does not retrace the first ride.
It uses different streets and meets the church from the opposite side, so the
player has to recognise the church rather than follow their own path. No notice,
sign or atlas text in the pilot names the church or points to it. Recognising it
is up to the player.

`tests/first-fare.test.ts` keeps the pair honest: both routes pass within 15 m of
the church footprint on different streets, with headings at least 90° apart; both
are short local rides; the start is inside the bay and facing the ride; and the
demo driver can physically complete both (paid at 67 s and 158 s of simulated time).

## Rules preserved

- No new guidance: no arrow, route line or landmark highlight. The pilot changes
  only where the car starts, the clock and which passenger leads the list.
- The atlas knowledge marker is untouched. As in a normal fresh start, the session
  begins with no marked position.
- Saves store the pilot step (`pilotStep`, absent outside the pilot). The map
  manifest is unchanged, so the map signature and older saves are unaffected.
- The demo never uses the pilot.

## Playtest record

Every fresh taxi session, standard or pilot, keeps a playtest record. The pause
menu shows it in one line, for example:

> Playtest record · First local fare · boarded 0:41 · first fare paid 2:58 · return fare paid 5:12 · 1 information request, 2 atlas looks.

Time counts while driving or reading the atlas or fare list. It stops while the
pause menu is open and once the opening is complete. The opening is complete at the
first payment in the standard opening. In the pilot it is complete after the return
fare, or after the player chose another job. Each information request and atlas
opening is noted with its stage: *before boarding*, *first ride* or *return trip*.
The last 20 records are kept in browser storage under `cerea-opening-log`, as JSON
with the help events and `seconds`: whole seconds, as the pause menu shows them.
A loaded save has no record.

Each entry also says how the opening ended (#145):

- `complete`: the opening is complete, as above. Its `seconds` stop there.
- `abandoned`: the session ended before that, by **Main screen**, loading a save,
  starting again or closing the window. Its `seconds` are the time when it ended.
- `in progress`: the session is still running, or it closed without a chance to
  say so (a crash, or a killed process). Its `seconds` are from the last time it
  was written: on every pause, boarding, payment, pilot exit and help request.

A start left before any time counted, and before any help or passenger, is not
kept, so it never pushes a real record out of the 20.

## How to run the comparison

With first-time players on keyboard and on a standard controller:

1. Half start with **Begin game**, half with **First local fare**. Do not explain
   the pilot or mention the church.
2. Note the pause-menu record (or copy `cerea-opening-log` from the browser or
   desktop DevTools console with `localStorage.getItem('cerea-opening-log')`).
   Pause, or go to the main screen, before copying, so the entry is current.
3. Note where players hesitate or ask the observer for help, beyond the in-game
   help the record already counts.
4. During the return ride, note whether the player says they recognise the place
   **without prompting**, and when.
5. Afterwards, ask which trip they would choose next.

Provisional target: first paid fare within five minutes, and unprompted landmark
recognition on the return. Record the results on #135 before expanding the pilot.

| Player | Input | Opening | Boarded | First paid | Return paid | Help (info / atlas) | Recognised unprompted? | Next trip choice |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| | | | | | | | | |

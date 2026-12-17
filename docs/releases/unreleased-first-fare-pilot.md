# Unreleased: optional first local fare pilot

The Veronese briefing offers **First local fare** beside Begin game (#135). It starts
at 10:00, stopped in Cerea's Biblioteca bay where a passenger is waiting. Her short
ride passes San Zeno; after she pays, a second passenger at the same stop rides past
the church from its other side. Both lead the ordinary fare list. The rest of the
list, free driving, the atlas and information requests work as usual, and choosing
any other job ends the pilot. There is no new guidance, and the atlas marker is
untouched.

Every fresh taxi session now keeps a playtest record. The pause menu shows time to
first boarding and payment, the pilot's return fare, and information and atlas use
by stage. The last 20 records are kept in browser storage (`cerea-opening-log`).
Each says whether the opening was completed, abandoned or is still in progress,
with its time in the same whole seconds as the pause menu. Starts left at once
are not kept (#145).

Saves gain an optional `pilotStep` only during the pilot. Map manifests, map
signatures and existing saves are unchanged. See
[the pilot and playtest protocol](../FIRST_FARE_PILOT.md).

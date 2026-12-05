# Unreleased: key hints in the stopped prompt

When the taxi is stopped, each command in the prompt at the bottom of the screen now
has a small, dimmed cap in front of it showing what triggers it (#150). For example,
`O` Request fares, `F` Ask for information, `T` Atlas and `R` Select reverse. After
you press a controller button or push a stick, the caps show the controller's
buttons instead (`D↓`, `View`, `Y`, `B`). The next key press or mouse movement
switches them back. A connected controller you are not using does not change them,
and where the controller is unavailable (a restricted browser preview, or a
disconnected pad) the caps always show keys.

The caps come from your current bindings, so remapping a command in Change controls
changes its cap at once. The prompt also uses the window's full width now: at
1280 × 720 and wider it stays on one line even with a long passenger name. In windows
narrower than 600 px the caps are hidden, because the prompt already needs two lines
there. Every other screen still describes actions only. Change controls remains the
full list of bindings. Saves are unaffected.

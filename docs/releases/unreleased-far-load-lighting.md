# Unreleased: people and lighting after loading a far save

Sometimes, after **Continue saved game** moved the taxi to a far part of a streamed map, the people
nearby were missing and some façades were darker than usual (#151). Both are fixed.

- The full figures that replace the simple ones near the taxi could be built a whole tile away from
  where they belong, depending on timing. They now always stand where the simple figures stood.
- The sky's ambient light came from the side instead of from above, in a direction that depended on
  where the taxi happened to stand when the scene was last re-centred. It now always comes from above,
  so walls facing away from the sun are lit the same way every time. They can look a little different
  from before.

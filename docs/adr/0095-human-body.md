# ADR 0095: A human body for the players

Date: 31 December 2026. Status: accepted (owner: "can we make the players still more clear and their structure").

## Why

The body of ADR 0088 was soft shapes melted together in code. Close to the camera the face, the hands and the
shoulders looked like clay. No amount of tuning gives such shapes the structure of a person.

## What

- The body is now the MakeHuman base mesh (CC0, free for any use, no credit required; we credit it anyway).
  `frontend/game-3d/scripts/build-body.py` makes him a sporty young man, puts him on the skeleton we already
  have, so every movement of ADR 0089 to 0094 stays as it was, and writes `src/stage/man.ts`.
- Shirt and trousers are their own layers with a collar, sleeves and hems; hands have fingers, closed round the
  bat in gloves, open for the keeper. Eyes are real balls behind lids. The shader still paints everything, so
  edges are sharp at any distance; each part now says what it is instead of being guessed from its place.
- Two sizes: 12,660 points near, 3,742 far. On a phone the partner and the keeper are the far one.
- The beard and the skin differ from man to man. All share one face shape for now.

## Cost

The 3D part of the app, loaded only when a match in 3D is opened, grows to about 0.6 MB compressed. The body
is no longer worked out in the browser. How smooth it runs on a real phone has not been measured.

## Turned down

Ready-made player models from shops (price, unclear terms for a game whose files anyone can download) and
Mixamo characters (raw files may not be passed on). Players that look like real cricketers: not without their
permission.

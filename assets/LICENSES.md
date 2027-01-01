# Asset licences

Every 3D model, texture, sound and font shipped with the game is listed here with its source and licence (README "Free 3D assets"). Attribution-required assets also go on the credits page.

| File | What | Source | Author | Licence | Changes |
|---|---|---|---|---|---|
| `frontend/web/public/3d/robot-expressive.glb` | Rigged robot character with animations (Idle, Running, Punch and others), used for both the bowler and the batter in the 3D feasibility test (P6-01) | three.js repository, `examples/models/gltf/RobotExpressive/RobotExpressive.glb` (https://github.com/mrdoob/three.js), fetched 19 December 2026; SHA-256 below | Tomás Laulhé (Quaternius); glTF conversion and expressions by Don McCurdy | CC0 1.0 (public domain dedication), as stated in the model's README in that repository | None to the file. In the game it is scaled to 1.8 m and its main material tinted per side |

SHA-256 of `robot-expressive.glb`: `047f5e5fb3bb6d378bd1df16ca6137f2a596c99b3a1b5690b4020c05aaf6f319`.

## Recorded movements (motion capture)

`frontend/game-3d/src/stage/clips.ts` holds short parts of 16 recordings, fitted to the game's own skeleton by `frontend/game-3d/scripts/build-clips.py`. The recordings themselves are not shipped.

- **Source:** the CMU Graphics Lab Motion Capture Database (http://mocap.cs.cmu.edu), as BVH files by Bruce Hahne, from https://github.com/una-dinosauria/cmu-mocap, fetched 30 December 2026.
- **Terms:** CMU states that the data is free for use in research and commercial projects worldwide; Bruce Hahne adds no restriction (`READMEFIRST.txt` in that repository). They ask for this text: *The data used in this project was obtained from mocap.cs.cmu.edu. The database was created with funding from NSF EIA-0196217.*

| File | Recorded as | Used for | SHA-256 |
|---|---|---|---|
| `64_01.bvh` | golf swing | stance, lift, drive | `f808d01556c4e8f2cf11422a88579f6b30536adf7ed0d5cbed652e82ad3baf7d` |
| `124_07.bvh` | baseball swing (two of them) | pull, cut | `fe848034a77cac57ff49a77e9a57d2af3d714f549ced078b128e458910666ba4` |
| `64_09.bvh` | golf swing | second drive, lofted drive | `6ee283f5ef4a3d5d59fc347795456ee142126c232e7bc9ae8163db3d2b66d988` |
| `124_08.bvh` | baseball bunt | push along the ground, sweep | `a76280367fe78037b28d14c34aa78cdced37343fd4de07de38e1ac05df9816e6` |
| `77_02.bvh` | standing | umpire, waiting batters | `d6eef8f4ab182bef1bb5db0c46cbec0261b81a63ce1720b8a19777b7e79887a9` |
| `124_01.bvh` | baseball pitch | waiting bowler, delivery, fielders' throw | `eee88ea11954d3448e13c847a403ab9a88f264d575c21427f61e722bb0d3cd58` |
| `07_01.bvh` | walk | spinner's run-up | `f8d82ea6ed1aab0cb7d9ee680f476b65471e2322e1da84add8a8527a2cb0b9a2` |
| `127_23.bvh` | run, dive over, roll, run | diving catches and stops | `72ab1e5e283edf538ecfbdb4b08512ba8415d0c3ad560cdfd5745ded10d68adc` |
| `82_10.bvh` | sad walk | batter walking off | `ffcc19825419a17c7c5ca16354d61b31abe1c62098a06dcfaf9b4e24722d6881` |
| `20_11.bvh` | high five, one of two people | high five | `61f2179bdca4f8114acdb1965f6eca872161734157aa805c81dd95d9edc13d51` |
| `21_11.bvh` | high five, the other | high five | `99afb552558aff124574f4b1193b5e155883b05370b5fde67e5e57a0ccd00c16` |
| `09_01.bvh` | run | run-up, running fielders | `90641ccca814b9d8d59f63576a548bb5612477364462d142a9f741268fbe3b78` |
| `102_23.bvh` | basketball defence | fielder ready | `cc4a64b95041ad4c697a85cb33002f3444ac9b4decaf66bbfe28db7a335c9a42` |
| `34_01.bvh` | throw and catch | catch | `0f6054784bb483a0e17b42c79fbe4f717c9b779688bc687ea30f06950f2d89e0` |
| `111_17.bvh` | pick up | fielding the ball | `8bf6c89eb86b2fd38843fa7c523cd15a3bc0b181cca315416070003593e00755` |
| `79_69.bvh` | very happy | celebration | `35c5a46c0d1042b4eb4c0c0d5e71319abb39b50b4587b10202127ee1cb1ef579` |

### The bowling action

One more movement in the same file (`over`) is from Cosindra's MotionSmith library, "Cricket bowl", take 5, downloaded by the owner on 31 December 2026 (https://cosindra.ai/motionsmith/motions/cricket-bowl). It was made there by a generator from a description, not recorded from a person. **Licence:** Cosindra Library License (https://cosindra.ai/terms, section 6.2, of 30 December 2026): free for commercial use in games and apps, changes allowed, no credit required; the file itself may not be passed on alone or in a pack, and it must not be used to train other generators. Only the part used, fitted to our skeleton, is in the repository; the downloaded file is not. `cosindra_bowl.bvh`, SHA-256 `d55cf54c0d9d33ca046cf38927bac4dfdf83a8cc19c2f1e182dd9c06241defe9`. Animations by Cosindra (cosindra.ai).

The drive (`cover`) is from the same library under the same licence: "Cricket cover drive", take 4, downloaded by the owner on 31 December 2026. `cosindra_drive.bvh`, SHA-256 `12725587ed7ba56d7bfa5694811f42b858471219b0286a71ee2b5601a197d37e`.

The stadium, pitch, stumps, ball and floodlights are built in code from simple shapes; there are no image textures.

## The players' body (`frontend/game-3d/src/stage/man.ts`)

Base mesh, cloth layer, shape targets and joint weights from MakeHuman
(<https://github.com/makehumancommunity/makehuman>, `makehuman/data`), released under **CC0 1.0** by the
MakeHuman project ("C. The license for the bundled assets" in its LICENSE.md). No MakeHuman program code
(AGPL) is used or shipped. Changed and packed by `scripts/build-body.py`; shoes, caps, helmets, pads and all
the paint are our own. He is a mix of shapes, not a likeness of anyone.

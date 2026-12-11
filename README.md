# Flappy Bird — Reverse Engineered

A clean-room, gameplay-faithful Flappy Bird remake that runs entirely in the browser. No build step, no dependencies, no external assets.

## Play

Open `index.html` directly, or serve the folder locally:

```powershell
python -m http.server 8000
```

Then visit `http://localhost:8000`.

Hosted copy (HTTPS, used by the Nokia install below):
<https://zenvalt.github.io/flappy-phone/>

## Controls

| Action | Input |
| --- | --- |
| Start / flap | Click, tap, `Space`, `↑`, `W`, `Enter`, or `5` |
| Cheat mode | `A` or `0` toggles ghost mode |
| Pause / resume | `P`, `Esc`, `9`, or the pause button |
| Sound on/off | `M`, `8`, or the speaker button |
| Retry | Tap the game-over scorecard, or press `5` / `Enter` |

## Reverse-engineered behavior

The game uses a fixed 60 Hz simulation so the feel does not change with monitor refresh rate.

| System | Value / behavior |
| --- | --- |
| Canvas | 288 × 512 logical pixels (original portrait proportions) |
| Gravity | 0.47 px/frame² |
| Flap impulse | −8.15 px/frame |
| Max fall speed | 11.2 px/frame |
| Pipe scroll speed | 2.05 px/frame |
| Pipe gap | 108 px |
| Pipe width / cap | 52 px / 26 px |
| Pipe spacing | 172 px |
| Bird hitbox | 22 × 18 px (forgiving inset) |
| Ground line | 400 px |
| Score trigger | Bird fully clears the pipe |
| Medals | Bronze 10, Silver 20, Gold 30, Platinum 40 |
| Progression | Get Ready → Play → Hit flash + shake → Bird falls → Scorecard |
| Persistence | Best score, new-best badge, and mute state via `localStorage` |

Cheat mode (`A` or `0`):

- Completely invisible: the game looks exactly the same as a normal run.
- Pipes become pass-through, so the bird can fly straight through every pillar and keep scoring.
- Ground and ceiling collisions become safe bounces instead of deaths.
- Pressing the cheat key again turns the cheat off. High scores still save normally.

Additional details reproduced:

- Three-frame wing animation and velocity-driven bird rotation.
- Parallax clouds, skyline and bushes; scrolling grass/dirt pattern.
- Pipe caps with overhang hitboxes, ceiling and ground collisions.
- Death sequence with white hit flash, screen shake and falling bird.
- End-of-run scorecard with medal, score, best, new-best badge and play button.
- Synthesized flap, point, hit, die and swoosh sounds using the Web Audio API.
- Pause on tab switch, responsive mobile layout, and seamless touch controls.

## Install on a Nokia 220 4G

The Nokia 220 4G (2024) runs **Series 30+** with HMD's **Cloud Phone / Cloud Apps** platform. It cannot run `.jar`/J2ME or `.vxp` files, but Cloud Phone runs real HTML5/Canvas apps on remote Chromium servers and streams them to the phone. This game is built for exactly that. Cloud Apps is not available on the 220 4G sold in Europe or China.

The phone needs the 2024 Cloud Phone model (Cloud Phone 2.5.1). Check **Cloud Apps** on the home screen; if the phone has no Cloud Apps portal, this method will not work.

### 1. Host the game (already done)

The playable copy is at <https://zenvalt.github.io/flappy-phone/>. It must be HTTPS; Cloud Phone will not load `file://` or plain HTTP.

### 2. Create a free Cloud Phone developer account

1. Go to <https://www.cloudphone.tech/developer-program>.
2. Register with an email address. There is no cost.
3. Open the access link emailed to you and go to <https://www.cloudphone.tech/my>.

### 3. Add the game as a widget

In the developer console, add a widget with:

| Field | Value |
| --- | --- |
| Name | `Flappy Bird` |
| URL | `https://zenvalt.github.io/flappy-phone/` |
| Icon | `icon.png` from this folder (80 × 80 PNG) |

You do **not** need to publish it publicly to sideload it on your own phone.

### 4. Enable Developer Mode on the phone

1. Open **Cloud Apps** / **Cloud Phone** on the phone.
2. Press the **left soft key** to open **Settings**.
3. Choose **About**.
4. Press the **left soft key 7 times**.
5. Press the left soft key to confirm **Yes**.

### 5. Add your phone's IMEI

1. On the phone, dial `*#06#` to show the IMEI (it is also under the battery).
2. In <https://www.cloudphone.tech/my>, open **IMEI List**.
3. Press the **+** button, enter the IMEI, and save.
4. Close and reopen the Cloud Phone app on the phone.

The unpublished game appears at the bottom of the Cloud Phone home screen with a wrench (🔧) icon. Open it and play.

### Phone controls

| Action | Key |
| --- | --- |
| Start / flap | `5`, `↑`, or `Enter` |
| Cheat mode | `0` |
| Pause / resume | `9` or `Esc` |
| Sound on/off | `8` |

Cloud Phone renders the game on a server and streams it over 4G, so controls have more latency than a normal phone. Cheat mode (`0`) is useful there: pipes become pass-through, so lag cannot end the run.

## Notes

This project is an independent reimplementation of the game mechanics. The art is drawn procedurally and the audio is synthesized in code; no original Flappy Bird sprite, sound or code assets are included.

Files:

- `index.html` — page shell and HUD
- `style.css` — arcade frame and responsive layout
- `game.js` — engine, physics, rendering, audio, input and persistence

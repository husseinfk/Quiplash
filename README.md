# Aliplash

A local, zero-deploy Jackbox-style party game for **one host, a shared TV, and a phone per player**. Run it on your laptop over home Wi-Fi—no cloud hosting, no database, no accounts, and works completely offline once installed.

Includes a ready-to-play [Holiday Party sample pack](packs/holiday.json) across **four game modes**, plus a built-in prompt editor so you can swap in your own family or friend group's inside jokes in minutes.

---

## Quick start (under 2 minutes)

**Requirements:** [Node.js 22.13+](https://nodejs.org/) and everyone on the same Wi-Fi network.

1. **Clone and install** (internet needed once):
   ```sh
   git clone https://github.com/husseinfk/Quiplash.git
   cd Quiplash
   npm ci
   npm start
   ```
   If port `3000` is already in use, run `PORT=3001 npm start`.

2. **Open the three links printed in Terminal:**
   - **Host (`/host#…`):** Open the full private link from Terminal on your laptop. The secret token regenerates on every restart. Click **Play ↗** in the top bar if you want to play in another tab while hosting.
   - **TV (`http://localhost:3000/tv`):** Open in Chrome and put it on your living room TV:
     - **Chromecast:** Chrome menu → **Cast, save, and share → Cast → Sources → Cast tab**, then pick your TV. Cast *only* the TV tab (not your whole screen) so your private host controls stay hidden.
     - **HDMI / AirPlay:** Drag the TV tab onto the TV display and press **Control–Command–F** (macOS) or **F11** for fullscreen.
     - Click **Test & enable TV sound** in the lobby if you're playing Spelling Bee.
   - **Players (`http://<your-Wi-Fi-IP>:3000`):** Players scan the QR code on the TV (or type the printed URL) on their phones and pick a nickname. Refreshing or reopening the same URL in the same browser restores their seat and score.

3. **When the party's over:** Press **Ctrl-C** in Terminal. Scores and seats live only in memory; saved question packs stay in `packs/`.

> **Local Wi-Fi only:** Aliplash uses plain local HTTP on your home network (`0.0.0.0:3000`) and rejects non-LAN requests. Do not port-forward or expose it to the public internet.

---

## The 4 game modes

1. **Aliplash** *(Quiplash-style)* — Everyone answers the same prompt with their funniest joke, then ranks their top two favorites (200 / 100 pts). No voting for yourself!
2. **Bluff** *(Fibbage-style)* — Invent a believable fake answer to a weird trivia question. Spot the truth for 200 pts, and earn 100 pts for every friend fooled by your bluff (identical bluffs split the points).
3. **Who Said It?** — Submit a private story or confession (or skip). Up to five stories are revealed one by one—guess the author for 100 pts each. Authors sit out their own story.
4. **Spelling Bee** — The TV reads the word, its definition, and the word again using macOS's offline `say` voice. Players have 30 seconds to lock in one private spelling (200 pts for exact American spelling; capitalization and extra spaces don't matter).

---

## Customize with your own inside jokes

You don't need to touch code to personalize the game:

- **Edit right in the Host Lobby:** Click any upcoming prompt to rewrite it, reorder rounds, skip rounds, or add new prompts. You can even edit upcoming prompts *mid-game*—active and completed rounds stay locked.
- **Adjust rules:** Open **Game modes, timers & scoring** to toggle modes on/off or tweak timers and point values.
- **Save & reuse packs:**
  - **Save a copy** writes a `packs/custom-*.json` file (automatically gitignored so your private inside jokes and answers stay local).
  - **Export JSON / Import JSON** lets you edit packs in any text editor or generate a custom pack with AI using [`packs/holiday.json`](packs/holiday.json) as a template.

> Question packs contain Bluff answers and Spelling Bee words—keep your custom packs private!

---

## Running the party (Host tips)

- **Start game / Next game** shows a "How to play" screen on the TV and phones before starting the clock.
- **Pause** freezes the timer; **+15 sec** extends it; **End early** moves on immediately with answers received so far.
- Disconnected players keep their entries and scores and won't hold up the room.
- The TV automatically paginates long answer lists and leaderboards.

---

## Troubleshooting

- **Phones can't connect:** Make sure phones are on the same Wi-Fi (not a guest network with client isolation) and using your laptop's LAN IP (`http://192.168.x.x:3000`), not `localhost`. Allow incoming Node connections in your firewall and disable VPNs.
- **Port 3000 already in use:** Run `PORT=3001 npm start`.
- **Host controls say unauthorized:** Reopen the full `/host#…` link printed by the *current* Terminal session.
- **No TV speech (or hosting on Windows/Linux):** Offline voice narration uses macOS's built-in `say` command (Samantha voice, falling back to the default system voice). If TV sound isn't available, unmute the TV tab, click **Play word**, or expand **Read aloud if TV sound fails** in the private host panel.

---

## Development & tests

```sh
npm test          # Unit + 25-client Socket.IO integration tests
npm run test:layouts  # End-to-end Playwright walkthrough (phone, host & TV) using local Chrome
```

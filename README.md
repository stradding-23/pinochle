# Double deck pinochle

One live table for friends and family, with computer players for open seats. The server deals and keeps every hand, so nobody's browser ever holds another player's cards.

- `server.js` serves the page and runs the table over a WebSocket (`/ws`).
- `game.js` is the table: check-in, the dummy deal for partners, bidding, meld, play, scoring and the computer players.
- `public/engine.js` holds the card rules shared by the server and the page.
- `public/index.html` is the page.
- `store.js` saves the table (optional, see below).

## Run it on your own computer

```
npm install
npm start
```

Open http://localhost:3000. `npm test` plays a few whole games against the engine and checks the rules and that no view leaks another hand.

## Player ratings

`/ratings` (linked from the Lobby, never shown on the table) lists each person's **points above expected per hand**.

- Expected: after each hand the server deals the same four starting hands to four computer players and plays it out (they play the same way every time). That result is saved on the hand record as `expected`.
- Points above expected for a hand = (our points minus their points) minus (the same for the computers in our seats). Bidding, play and defence all count; the luck of the deal doesn't.
- Rating = the average over a person's hands, shown after 20 hands. Tap a name for the split by partner and by opponent.
- Hands a computer played for someone who was away don't count for them.
- Works with no saving set up (only hands since the last restart) and with an empty or unreachable database (shows "No ratings yet").

## Turn alerts
If someone sits idle on their turn for 30 seconds, the game nudges them:
- Page open: a short chime and a buzz on phones that support it, plus a flashing tab title if the page is in the background.
- Page closed or in the background: a notification. Alerts are on by default: the browser asks for permission the first time someone taps a seat. The **Alerts** chip in the top bar turns them off or back on for that device. One alert per wait, and no more until they come back to the game.
- iPhone and iPad: notifications only work when the game is opened from the Home Screen (Share, Add to Home Screen) and alerts are turned on there. Android and computer browsers work straight from the page.

The server makes its push keys on first start and keeps them with the saved games, so there's nothing to set up. To pin your own keys, set `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` (from `npx web-push generate-vapid-keys`).

## Saving games (optional)

With no settings the table lives in memory, and a server restart starts fresh.

- `FIREBASE_SERVICE_ACCOUNT`: the Firebase service-account key (the whole JSON file contents). Saves the live table to Firestore (`tables/main`), each person who checks in (`players`), and one record per finished hand (`hands`: all four starting hands, the bids in order, trump, meld, every trick, counters and scores).
- `DATA_FILE`: a file path. Saves the live table to that file and the hand records next to it. Useful on your own computer.

## Put it online (Render, free)

1. Sign in at https://dashboard.render.com with GitHub.
2. New > Blueprint, pick this repository, and apply. Render reads `render.yaml` and makes a free web service called `pinochle`.
3. When the deploy finishes, the address is shown at the top of the service page (something like `https://pinochle-xxxx.onrender.com`). Send that link to the family.

The free plan sleeps after 15 minutes with nobody on the page; the first visit after that takes up to a minute to wake it.

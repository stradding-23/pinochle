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

## Trainer

A **Trainer** button in the top bar (off by default, remembered on each device, separate from Coach) helps a person take as many points as possible. It only covers that person's own choices, and shows nothing when it's off.

- Bidding: what the hand is worth to bid (own meld + partner's meld, 10 unless they gave a meld bid, + the counters the computers count on).
- From meld on: **Expected** (our team meld + about 25 counters; 20 for a weak hand, 30 with 9+ aces) and **Taken** (our meld + counters won so far; the hand score at the end), live.
- Mistakes, as a short running list: bidding over what the hand supports or with no marriage, missing a meld bid or "save the dealer", a weaker trump suit, holding back an off-trump ace, leading into a known trump, missing the indicator or cross-ruff, dropping an ace on partner's ace when not sure, a counter on a trick partner may not win (or none when partner has it won), throwing away an ace, not winning a trick you could, giving the other team a counter.
- How much each mistake cost: when a choice differs from the computer's, the server plays out the rest of the hand with computers both ways and compares our hand score. Costs, and mistakes found only that way, show after the hand (the play-out sees every hand). The hand's total is capped at how far we fell short of the better of Expected and what four computers scored with the same cards, since mistakes overlap.
- Real time: a short pop-up names each mistake and why, as soon as it happens (tap it for the list; it fades after 8 seconds).
- Each mistake has "Show the hand": your hand, trump, the trick or bids so far, your choice and the computer's (marked), the computer's reason, and after the hand both play-out scores. The review has "How the N is worked out" (Expected, computers' score, what we scored, mistakes added up, the smaller of the two).
- End of hand: a "Trainer review" button on the result opens the review, with the computers' score from the same cards and a running total for the game.
- Not counted: hands or tricks a computer played for the person ("Play the rest for me", or away).

## Saving games (optional)

With no settings the table lives in memory, and a server restart starts fresh.

- `FIREBASE_SERVICE_ACCOUNT`: the Firebase service-account key (the whole JSON file contents). Saves the live table to Firestore (`tables/main`), each person who checks in (`players`), and one record per finished hand (`hands`: all four starting hands, the bids in order, trump, meld, every trick, counters and scores).
- `DATA_FILE`: a file path. Saves the live table to that file and the hand records next to it. Useful on your own computer.

## Put it online (Render, free)

1. Sign in at https://dashboard.render.com with GitHub.
2. New > Blueprint, pick this repository, and apply. Render reads `render.yaml` and makes a free web service called `pinochle`.
3. When the deploy finishes, the address is shown at the top of the service page (something like `https://pinochle-xxxx.onrender.com`). Send that link to the family.

The free plan sleeps after 15 minutes with nobody on the page; the first visit after that takes up to a minute to wake it.

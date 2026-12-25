# IPL Auction 2026 — Multiplayer web app

A Next.js + Firebase starter for an invite-only, multi-device IPL franchise auction. It uses Firebase Authentication (email/password + Google), Firestore realtime listeners, server-side Firebase Admin validation, and an optional server-side OpenAI auctioneer.

## Auction rules implemented

- 10 franchises; one owner per franchise (plus one room admin).
- Invite-only rooms with room ID + invite code.
- ₹80 crore virtual purse per team.
- Exactly five free retentions from the participant's selected 2026 franchise. Retentions are ₹0 and do not reduce the purse.
- Squad cap: 21; overseas cap: 8.
- 30-second bidding window; each accepted bid resets the timer.
- A player can be sold only once in a room.
- Server validates membership, team ownership, purse, player uniqueness, squad size, overseas limit, auction status, and bid increments.
- Hybrid auction control: admin opens players / pauses / settles; AI writes short auctioneer announcements. Admin can override by closing a player early.
- Stats fields support IPL career and 2026 season stats, role, batting/bowling style, and photo URL.

**Important:** the project does not include an invented or purportedly official player database. Import verified player records and 2026 stats into Firestore before hosting an auction. The included CSV is only a schema template. The five-retention rule deliberately requires records marked `auctionStatus=retained`; auctioned players are not eligible for free retention.

## 1. Create Firebase project

1. Create a Firebase project at https://console.firebase.google.com/.
2. Enable Authentication providers: **Email/Password** and **Google**.
3. Create a Cloud Firestore database.
4. In Project settings, register a Web app and copy its config into `.env.local` using `.env.example`.
5. Create a service account in Project settings → Service accounts. Store its JSON as the single-line `FIREBASE_SERVICE_ACCOUNT_JSON` environment variable. Never commit it or expose it in a `NEXT_PUBLIC_` variable.
6. Deploy `firestore.rules` and `firestore.indexes.json` using Firebase CLI or the Firebase console.

## 2. Configure and run locally

```bash
cp .env.example .env.local
npm install
npm run dev
```

Fill in Firebase settings and the service-account JSON before starting. Open http://localhost:3000.

## 3. Import player records

Create documents in the Firestore `players` collection. Use the `id` column as the document ID and fields matching `players-template.csv`:
- `name` string
- `team2026` exact franchise name from the app
- `role`: `WK`, `BAT`, `AR`, or `BOWL`
- `overseas` boolean
- `battingStyle`, `bowlingStyle`, `photoUrl` strings (optional)
- `basePriceCrore` number or null
- `auctionStatus`: `auctioned` or `retained`
- `careerStats` object
- `season2026Stats` object

Use verified source data. For players retained by franchises and not auctioned, set `auctionStatus=retained`; their auction base price should be null and their retention cost is always zero. For auctioned players, enter their actual announced base price in crore. The app will not infer or fabricate official prices/stats.

## 4. Host on Vercel

1. Push this folder to a private GitHub repository.
2. Import the repository into https://vercel.com/.
3. Add all `.env.example` variables in Vercel Project Settings → Environment Variables.
4. Deploy. Use the generated HTTPS URL.
5. Set `APP_URL` to the deployed URL.

## 5. Run the auction

1. Admin signs in and creates a room with a private invite code.
2. Share the room ID and invite code privately with exactly ten participants.
3. Each participant signs in, joins, and selects one available franchise.
4. Each submits exactly five eligible retentions.
5. Admin starts the auction after all ten owners and all five retentions are present.
6. Admin opens a player by entering that player's Firestore document ID. Owners bid using the displayed increment button. Admin can settle after the 30-second timer or force-close early.
7. AI auctioneer announcements require `OPENAI_API_KEY`. Without it, a deterministic fallback announcement is used.

## Security notes / known next steps

- All auction mutations go through Next.js API routes using Firebase Admin SDK. Firestore client writes are denied by rules.
- The server verifies Firebase ID tokens and checks room membership on each action.
- Never expose Firebase service account credentials or OpenAI API keys to the browser.
- For a public production deployment, add Firebase App Check, rate limiting (e.g. Upstash), audit logs, server-side scheduled timer settlement, and a dedicated admin invitation workflow.
- The room admin is created by the person who creates the room. This starter supports the admin's hybrid controls; it does not yet implement admin transfer.
- This starter enforces squad maximum and overseas maximum. Role composition minimums and playing-XI composition are intentionally not hard-coded because the earlier conversation treated those as proposed rules, not confirmed final rules.
- Player stats are displayed as structured data from Firestore; style the profile view further if you want richer formatted career/season stat tables.
- This is a deployable starter, not a hosted service. Firebase and Vercel setup and verified player-data import are required before anyone can use it across devices.

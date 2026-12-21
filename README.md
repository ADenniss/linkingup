# linkingup

[Open linkingup](https://linkingup.azzagames.com/) · [Desktop preview](docs/desktop.png) · [Mobile preview](docs/mobile.png)

The public site is open for free registration. The first view is an isolated guest demo with fictional friends and conversations. Visitors can choose **Sign up** or **Log in**. Regular accounts start with an empty inbox. Use **Friends → Add friend** to search for a username, or **Discover servers** to join a community. No checkout or paid tiers are enabled.

## Claim the site owner account

1. Open [owner setup](https://linkingup.azzagames.com/owner) and register or log in with your own account.
2. Check the username, re-enter your account password and paste the private key from [your local owner file](data/owner-access.txt). Keep the file private. The key never belongs in a chat message, URL, source control or client bundle.
3. Press **Claim owner access**. Only one account can do this. The crown opens the owner panel. Find a member to grant or remove unlimited bot creation, reset their weekly count, or view their creation history and reports.
4. In **Settings → Account**, enter your password and click **Generate recovery code**. Save it offline. Use **Log in → Forgot password → Use recovery code** if needed. A code lasts up to one year. Recovery, account credential changes and generating another code invalidate the old one.

The first public signup receives ordinary permissions. The previous private test database stays separate. Preview passphrases are unnecessary for public signup. The public site, local Node server and Cloudflare simulator each have independent accounts.

## Open messages inside Azza Games

On [Azza Games](https://azzagames.com/), choose **Open messages** to open linkingup above the game list. **Back to games** closes the panel, including any active call, and preserves the selected author and sort order. **Open in new tab** opens the standalone site.

The launcher lives in the Azza Games repository under `home/`. Its card sits outside the game grid so it never enters the game catalogue. Only the public `/embed` page allows framing by `https://azzagames.com`. The homepage loads it on demand and removes the frame when the dialog closes.

Run `node tests/azza-browser.mjs --home /path/to/azzagames/home` to test local homepage files with the live messenger in Chrome. Run `node tests/azza-browser.mjs --deployed` to check both deployed sites.

## Back, Forward, messages and calls

Browser history follows conversations, tabs, settings, search filters, side panels and dialogs. Returning to a screen restores its view without replaying actions such as sending, joining, calling or installing a bot. Chat and bot drafts live in memory for the current tab. Reloading clears unsaved drafts. Back minimises an active call or game. Use **Disconnect** or **Close game** to end it.

Incoming voice and video calls appear over the current screen for up to 30 seconds, including over games and Settings. **Answer** requests the required devices. **Decline** leaves your current screen in place. Muted conversations, blocked people, Do Not Disturb and the incoming call preference are respected.

Direct messages, group messages, mentions and replies show a banner with the sender and a preview. Choose the banner to open the message, or dismiss it and find the message later under **Notifications**. Reading a chat clears its message alerts. To see every server message, turn on **Settings → Notifications → All server messages**. Mutes, blocks and Do Not Disturb silence banners and device alerts.

Linkingup checks for notification permission while a signed-in tab is open. It listens for browser permission changes and checks locally every 15 seconds while the tab is visible. Select **Allow notifications** and approve the browser request to enable messages and calls. **Not now** dismisses the prompt for this account on this browser. You can change each alert type separately in **Settings → Notifications**.

Inside Azza Games, the permission request names **azzagames.com**. You can approve it without leaving the messages panel. If your browser already blocks alerts, allow notifications for azzagames.com in the browser’s site settings. Selecting a notification reopens the conversation in Azza Games.

Your lock screen may show the sender's or caller's name. Message text stays inside linkingup. Alerts while the site is closed require Web Push. On iPhone, open linkingup from the Home Screen.

The first device subscription creates a Web Push signing key in the workspace database. Signing out stops delivery. The browser remembers each account’s choices and reconnects an existing subscription on the next sign-in if permission remains granted. Push requests carry no message or caller details. The service worker retrieves current invitations and recent unread message alerts using the signed-in session. Opening a notification never turns on the microphone or camera.

The Azza Games launcher and its push-only `home/linkingup-worker.js` live in the Azza Games repository. The launcher handles permission and push registration for its own origin. The embedded page saves the subscription through its own authenticated API. Only the pending alerts and decline routes accept requests from Azza Games, and both require a matching push endpoint and session.

## What to try

- Send a direct or group message, share a file or voice note, pin a message, react, or start a call. The call controls include video and screen sharing. Calls are peer to peer, with up to ten participants. The browser needs device permissions.
- Create a server, invite a friend, configure roles and add a restricted channel. Server owners and authorised moderators can warn, time out, kick or ban members. Users can block people and submit reports.
- Open **Bot Store** to install a bot. Try **Quick Poll** with `/poll Friday?|Yes|No` or **Azza Games** with `/games`. **Create bot** lets you pick a template, combine triggers, conditions and actions, test the result and save or publish it.
- Each account gets three new bot creations per week. New drafts count. Edits are free and deletion does not refund a creation. The server resets usage at Monday midnight in the account’s local time zone. Changing zones cannot bring the current reset forward. Owner grants are free and stay active until revoked.
- **Game Hub** gets its catalogue from [Azza Games](https://azzagames.com/). It checks the homepage about every five minutes and keeps the last good copy if a refresh fails. New games must use the existing `a.game-card` markup, a unique `data-slug`, a title in `h3` and an HTTPS Azza Games URL. If a game prevents embedding, use the external link. Friendly tournament scores are entered by participants.

## Run and test locally

Use Node.js 22.16 or newer with the lockfile.

```sh
npm ci
npm run dev
```

Open [the Node server](http://127.0.0.1:4173/). Register an account, then run `npm run owner -- username` and reload to set the **local** owner. `npm run build` bundles React with esbuild. `npm start` serves the last build. Set `OFFLINE=1` to skip live catalogue requests. `DATA_DIR` defaults to `data`. The local server saves SQLite data and uploaded files there and keeps seven daily database snapshots when left running. Back up the files directory separately.

```sh
npm test
npm run test:browser
npm run test:history
node tests/embedded-history.mjs /path/to/azzagames/home
CHECK_GAME=1 npm run test:browser
```

Core tests cover the time zone rules, messaging, permissions, no-code bots, game sync and tournaments. Browser tests launch Chrome with temporary databases, two browser contexts and simulated microphones and cameras. The optional game check loads the live Azza Games chess page.

## Cloudflare deployment

The deployed Workers service keeps its original internal name `linkingup-private-preview`. `ACCESS` is `public` and `COHORT` is `azza-public-v1`. Keep the service name and cohort stable to preserve access to the same data. The Worker serves the app on the linkingup subdomain only. A SQLite-backed Durable Object stores accounts, rooms, messages and uploaded file chunks. WebSockets carry live events. A scheduled alarm handles catalogue refreshes, bot timers and cleanup. The public workspace is a single database and has not been tested under large global traffic.

For local Worker testing put separate random development values for `OWNER_KEY`, `TEST_KEY` and `COOKIE_KEY` in the ignored `.dev.vars` file. Use an isolated local database. Start the simulator in one terminal and run the tests in another. Use `--claim-local` only on a fresh local database.

```sh
npm run build
node_modules/.bin/wrangler dev --local --ip 127.0.0.1 --port 8792
```

```sh
node tests/public-browser.mjs --claim-local
node tests/public-check.mjs --test-signup
```

For an authorised update to the public site, use the existing Cloudflare account and its private `data/cloud-secrets.json`. On a new machine, restore the existing secrets from private storage before deploying. `node cloud/prepare.mjs` generates keys when the file is missing. To rotate credentials, update the secrets and matching local access records together, then deploy. Rotating the setup key does not transfer site ownership.

```sh
npm run build
node_modules/.bin/wrangler types
node_modules/.bin/wrangler deploy --secrets-file data/cloud-secrets.json
node tests/public-browser.mjs --deployed
node tests/public-check.mjs --deployed
```

The deployed checks open a guest session. Adding `--test-signup` to the API test creates and deletes a temporary regular account. The tests never claim the deployed owner account. For a newly created DNS name, `--fresh-dns` can be used during checks.

## Service connections and limits

- Email delivery is off. The public Worker can use `MAIL_TOKEN` and `MAIL_FROM` for Resend. The standalone server uses `SMTP_URL`, `MAIL_FROM` and `PUBLIC_URL`. The current signup flow checks the email format and does not verify mailbox ownership.
- AI actions require `AI_URL` for a compatible chat completions service. `AI_KEY` and `AI_MODEL` configure the provider. No model is connected. Ordinary bots run on built-in actions.
- Calls use STUN by default. Add TURN via `ICE_SERVERS` as a JSON array of browser ICE servers for networks that need a relay. These settings are sent to the browser, so avoid embedding long-lived private keys.
- The optional `POST /hooks/catalogue` accepts `SYNC_SECRET` as a bearer token for an immediate refresh. Automatic imports work without it. Verified game leaderboards need participating game backends to send `game`, `user` and an integer `score` to `POST /hooks/score` as JSON with a per-game bearer token from `SCORE_KEYS`. Keep those keys on the server. Live score reporting has not been connected.
- The cloud app limits uploads to signed-in users, 16 MiB per file and 128 MiB of stored uploads per user. File checks cover format and size. There is no malware scanning service. Chat messages and attachments are stored on the server and are not end-to-end encrypted.
- The interface uses English. Times follow browser locale and time zone settings. Verify provider usage, capacity, backup restoration, privacy and abuse handling before a large rollout.

[Original artwork and built-in image generation prompts](docs/artwork.md)

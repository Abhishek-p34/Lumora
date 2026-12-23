# Lumora

Lumora is a MERN social network for multilingual communities. Members can follow creators, share updates and translate individual messages without leaving a conversation. An optional screen-time summary helps them see how long they spend on Home.

![Lumora sign-in page from a local production build](docs/login.png)

![Following feed preview with local sample data](docs/feed-preview.png)

## Features and functionality

1. Register two accounts in separate browser profiles. Publish a text post with `#Lumora` from the first account.
2. Use Explore in the second account to find the hashtag. Open the author's profile and follow them. Return to Home to see the post, like it and add a comment.
3. Start a conversation through Messages. Reply, react or translate a received message. The sender can edit or delete their own messages.
4. Open Wellbeing, enable tracking and save your settings. Keep Home visible for a minute and check today's usage and the weekly chart. Other sections require an additional opt-in.
5. Choose **Add story** on Home to share a JPEG, PNG or WebP photo up to 5 MB with an optional caption. Followers can open colored rings to view Stories. Gray rings link to profiles.

6. Open the heart icon for Notifications. The first load can restore up to 60 older events per category as read. Filter by type or follow someone back directly from the drawer. New follows, likes, comments and direct messages appear here. Open an item to mark it read or clear all unread indicators at once.

See the [official feature roadmap](docs/roadmap.md) for message translation, scheduled delivery and wellbeing controls.

## Technologies and application architecture

| Layer | Responsibilities |
| --- | --- |
| React, React Router, Vite | Pages, navigation, forms and interactive state in `client/src` |
| Axios and Socket.IO | HTTP requests, live message delivery and HTTP fallback for sending |
| Node.js and Express | Routes, JWT authentication, validation and controllers in `server` |
| MongoDB and Mongoose | Users, relationships, posts, likes, comments, conversations, messages and wellbeing sessions |
| Optional services | Supabase Storage for images and LibreTranslate for translation |

The feed selects posts from the current account and followed creators. Like and comment counts are aggregated for the visible page. Direct messages use a client-generated message ID so a retry can reuse the persisted message. Both HTTP and socket handlers use the same messaging service.

## Local setup

Use Node.js 24, npm and a running MongoDB instance. From the repository root, install both dependency trees.

```sh
npm ci --prefix server
npm ci --prefix client
```

For a new checkout, copy `server/.env.example` to `server/.env`. Keep existing local settings if already configured. Set a private random `JWT_SECRET` and point `MONGODB_URI` to a development database. The default MongoDB address is `mongodb://127.0.0.1:27017/lumora`.

| Setting | Purpose |
| --- | --- |
| Server `PORT` and `CLIENT_URL` | Default API port 5000 and browser origin `http://localhost:5173` |
| Client `VITE_API_URL` | Defaults to `http://localhost:5000/api`. For another server, create `client/.env` using the client example and include the final `/api` |
| Server `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `SUPABASE_BUCKET` | For uploads, configure a public-read bucket named `lumora-media`. Keep service credentials on the server |
| Server `LIBRETRANSLATE_URL` | Base URL of a separately running provider, default `http://localhost:5001`. The service must accept POST requests to `/translate` without an API key |
| Server `OLLAMA_TRANSLATION_MODEL` | If local LibreTranslate cannot be reached, Lumora tries Ollama on the API host at `127.0.0.1:11434`. Default model is `llama3.2:latest`. Set to `off` to disable fallback. |

Text posts and direct messaging work independently of the two optional providers. Translation sends the requested text to the configured provider. Available language pairs depend on its installed models. The interface offers English, Hindi and Marathi.

## Running Lumora

Run these commands in separate terminals from the repository root.

```sh
npm run dev --prefix server
```

```sh
npm run dev --prefix client
```

Open [Lumora](http://localhost:5173) and check [API readiness](http://localhost:5000/health). The server waits for MongoDB before listening. If Vite chooses another port, update `CLIENT_URL` and restart the API.

## Testing

```sh
npm test --prefix server
npm test --prefix client
npm run lint --prefix client
npm run build --prefix client
```

The local review passed 37 server tests and 6 client tests. The API tests use an ephemeral loopback server and mocked Mongoose operations. Socket tests use a harness. Translation tests simulate provider responses. See the [manual verification checklist](docs/testing.md) for live checks.

## AI development experience

I used the [Code0 VS Code extension](https://marketplace.visualstudio.com/items?itemName=frigga.code0) to break five Lumora features into development tasks. For example, the messaging plan focused on the REST API first so I could check conversation membership and message retries separately from live delivery. The [Code0 task folder](Code0-Tasks/README.md) contains the five plans with their original IDs.

| Code0 activity | How it helped and final outcome | Verification available |
| --- | --- | --- |
| [Frontend redesign](Code0-Tasks/01-frontend-redesign.md) | Planned responsive navigation and a central feed while preserving existing sign-in routes. | See the [feed preview](docs/feed-preview.png) and [navigation component](client/src/components/Navbar.jsx). |
| [Account and wellbeing foundations](Code0-Tasks/02-account-and-wellbeing.md) | Split profile models, authentication validation, consent controls and session storage into separate tasks. Home now saves visible sessions after opt-in. | The social API tests check incomplete registration, opt-out and empty totals. |
| [Social feed](Code0-Tasks/03-social-feed.md) | Connected profiles, follow relationships, hashtag discovery, posts and interactions across React and Express. | The social API tests check profile counts, author filtering and related-record cleanup. |
| [Supabase image storage](Code0-Tasks/04-supabase-storage.md) | Planned the switch from Cloudinary to Supabase for profile and post images while keeping older image references usable. | The [storage service](server/services/storageService.js) handles image paths. Live uploads still need verification. |
| [Direct messaging](Code0-Tasks/05-direct-messaging.md) | Separated message persistence from REST controllers and included tests in the plan. The shared service checks membership and handles retries. | Message tests cover pagination, repeated sends, summary repair and sender-only changes. |

Codex assisted with a subsequent review, bug fixes, profile post browsing, screen-time totals, regression tests and documentation. The automated results above describe the repository checks. Personal walkthrough results have yet to be recorded.

## Known limitations

- The Stories row shows the latest 100 active photos from your account and accounts you follow. MongoDB stores these photos directly. The API stops serving them after 24 hours and the TTL index removes expired data asynchronously.

- Screen time counts visible sessions and groups them by local start date. Multiple tabs can overlap. The last partial session can be lost when the browser closes. Reminders are in-app only.
- Switching conversations clears unsent drafts. Delivery and read receipts are outside the current scope.
- Feed and comment pagination use timestamps. Items sharing a page-boundary timestamp can be skipped.
- Related-record and image cleanup is best effort. Partial failures can require manual cleanup.
- The production build and sign-in page were checked locally. Live database, media, translation and two-browser flows still need verification.

## Production recovery and scheduled messages

Set CLIENT_URL to the exact HTTPS frontend origin without a trailing slash. On the API service only, set RESEND_API_KEY and RESET_FROM (an email address on a verified Resend domain). Disable email click tracking to preserve the reset link fragment. Reset links expire in 15 minutes. A new request after one minute replaces the previous link. Check server logs for provider rejection codes if mail is missing.

The API polls every five seconds while running. For a sleeping service, set SCHEDULER_SECRET to a random secret of at least 32 characters. Configure a trusted external scheduler to POST /api/internal/run-schedules on the API host every minute with the Authorization header set to Bearer followed by a space and that secret. A successful run returns 204. Allow for startup delay. Keep the secret out of URLs and client settings. An always-on API can use the built-in poller alone.

After deployment, schedule a message between two test accounts, close both browsers, and check delivery after the scheduled time. Confirm that the recipient sees one copy and the sender sees a sent entry.

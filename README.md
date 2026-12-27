# Twiggy Genie

**AI-assisted food discovery and ordering over MCP.**

Twiggy Genie helps users find food that matches their preferences, budget and delivery needs. Users can browse dishes directly or ask Genie to recommend meals, update their cart and guide them through checkout.

The application combines a React frontend, an Express backend, PostgreSQL and a Gemini agent. An authenticated Model Context Protocol (MCP) server exposes the same commerce tools to external clients.

The supplied catalogue contains **120 restaurants and 3,000 dishes across six cities**, accompanied by **40 sample user intents**.

## Features

- Conversational food discovery with streaming responses and visible tool activity.
- Search by cuisine, dietary preference, declared allergens, price, rating, spice and estimated delivery time.
- Persistent user profiles, carts and order history.
- Cart additions, quantity changes, removal and item replacement.
- Order previews with expiring confirmation IDs.
- Additional approval for orders above ₹2,000.
- Simulated order progress with live updates and eligible cancellation.
- Shared group orders with participant restrictions.
- Voice recording and transcription into an editable message.
- Time-based meal suggestions.
- Eight authenticated MCP tools for external clients.

## Technology stack

| Layer | Technology |
|---|---|
| Frontend | React, TypeScript and Vite |
| Backend | Node.js, Express and TypeScript |
| Database | PostgreSQL with Prisma |
| Agent | Gemini with tool calling |
| MCP | Official TypeScript SDK with Streamable HTTP |
| Live updates | Server-Sent Events |

See [ARCHITECTURE.md](ARCHITECTURE.md) for the system design, data model and request flows.

## Live deployment

The frontend is deployed on Vercel and the backend is deployed separately on Render.

| Service | URL |
|---|---|
| Frontend | https://twiggy-genie-mcp-frontend.vercel.app |
| Backend API | https://twiggy-genie-mcp-backend.onrender.com |
| MCP endpoint | https://twiggy-genie-mcp-backend.onrender.com/mcp |

### Production environment configuration

- In the Vercel frontend project, set `VITE_API_URL` to `https://twiggy-genie-mcp-backend.onrender.com` and redeploy the frontend for the setting to take effect.
- In the Render backend service, set `CORS_ORIGINS` to exactly `https://twiggy-genie-mcp-frontend.vercel.app`. This is the backend's existing comma-separated CORS allowlist variable. If it is unset, the backend allows only `http://localhost:5173`.
- Keep `DATABASE_URL` and `GEMINI_API_KEY` only in the Render backend environment. Never commit `.env` files or secret values. `VITE_API_URL` is public configuration and must not contain credentials.
- Set `FRONTEND_URL` on Render to `https://twiggy-genie-mcp-frontend.vercel.app` so group invitation links use the deployed frontend.
- Set `MCP_URL` on Render to `https://twiggy-genie-mcp-backend.onrender.com/mcp` so the Gemini agent connects to the deployed MCP endpoint.
- Apply pending Prisma migrations to the production database with `npm run db:deploy` from `backend/` as a release step. Do not run `npm run seed` repeatedly on an already populated production database.

No deployment or production database command is run by this repository documentation update.

## Getting started

### Prerequisites

- Node.js 22 or later
- npm
- A PostgreSQL database
- A Gemini API key

### Configure the environment

Create `backend/.env` using `backend/.env.example` as a reference.

Configure the required values:

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | PostgreSQL connection |
| `GEMINI_API_KEY` | Gemini authentication |
| `GEMINI_MODEL` | Model used by the agent |

The model recorded for the latest audit is `gemini-3.5-flash-lite`. Model availability depends on the provider and account configuration.

Use `frontend/.env.example` as a reference for frontend configuration. `VITE_API_URL` specifies the backend API URL.

Keep API keys, database credentials and other secrets in the backend environment. Frontend environment variables must not contain secrets.

Actual `.env` files are excluded from Git through `.gitignore`.

### Start the backend

From the project root, open a PowerShell terminal:

```powershell
cd backend
npm ci
npm run db:generate
npm run db:deploy
```

For a new, empty database, load the supplied catalogue:

```powershell
npm run seed
```

The seed script is idempotent. It does not need to be rerun to inspect an existing database.

Start the backend:

```powershell
npm run dev
```

### Start the frontend

Open a second PowerShell terminal from the project root:

```powershell
cd frontend
npm ci
npm run dev
```

### Local addresses

| Service | Default address |
|---|---|
| Web application | http://localhost:5173 |
| Backend API | http://localhost:3001 |
| MCP endpoint | http://localhost:3001/mcp |

Use the actual URL printed by Vite if its default port is unavailable.

## Project structure

| Directory | Contents |
|---|---|
| `frontend/` | React interface, chat, Markdown rendering, voice composer and styles |
| `backend/src/` | Authentication, REST API, commerce services, guardrails, MCP server, Gemini agent and transcription |
| `backend/prisma/` | Database schema and migrations |
| `backend/data/` | Supplied restaurant and dish data, plus sample intents |
| `backend/scripts/` | Seeding, dataset validation and integration checks |
| `backend/evals/` | Evaluation runner, scorer and preserved reports |

## Using the application

1. Register or sign in and configure your delivery city, dietary preferences, allergens and budget.
2. Browse available dishes or describe what you would like to eat.
3. Add items and adjust quantities.
4. Review the itemized order preview.
5. Explicitly confirm the order. Orders above ₹2,000 require an additional approval.
6. Follow the simulated order progress or cancel while cancellation is permitted.

An example request is:

> Find something spicy under ₹300 that arrives within 30 minutes. I am vegetarian and cannot have peanuts.

Voice input produces editable text. Users review the transcript and send it through the normal chat flow.

## Connecting an MCP client

The MCP server uses Streamable HTTP at `/mcp` and requires a bearer token for the current user.

### Create a test user

Send a request to `POST /api/eval/token`:

```json
{
  "diet": "veg",
  "allergens": ["peanut"],
  "city": "Bengaluru",
  "budget": 500
}
```

Example response:

```json
{
  "token": "<bearer-token>"
}
```

Each successful request creates a fresh, isolated test user.

City-only profiles are also supported. The documented defaults are a vegetarian diet, no declared allergens and a ₹500 budget.

Connect the client to the MCP endpoint with this header:

```http
Authorization: Bearer <bearer-token>
```

The MCP smoke script demonstrates a connection using the official TypeScript SDK client.

### Available tools

| Tool | Purpose |
|---|---|
| `search_restaurants` | Find restaurants and dishes matching the requested constraints |
| `get_menu` | Retrieve eligible menu items |
| `add_to_cart` | Add or modify cart items through supported operations |
| `view_cart` | Retrieve the current cart and totals |
| `preview_order` | Validate the cart and create an expiring confirmation |
| `place_order` | Place an order using a valid confirmation |
| `track_order` | Retrieve the status of an owned order |
| `cancel_order` | Cancel an owned order when permitted |

## Ordering rules

The agent can search and explain recommendations without changing the cart. It asks for clarification when a request is ambiguous and updates the cart when the user clearly requests an item or edit.

The backend enforces ownership, dietary restrictions, declared allergens, budget and restaurant availability. These checks apply independently of the model’s response.

Restaurant descriptions are omitted from model-facing search and menu results to reduce exposure to instructions embedded in catalogue text.

### Confirmation

An order preview creates a confirmation ID bound to the user, cart version and profile version.

The confirmation:

- Expires after five minutes.
- Can be consumed once.
- Becomes invalid after relevant cart or profile changes.
- Cannot be used by another user.

Orders above ₹2,000 require a second explicit approval. The model’s output alone does not establish human consent.

### Delivery estimates and order progress

ETA combines preparation time with distance-based travel time. The calculation uses saved delivery coordinates when available, otherwise the configured city centre, and assumes a simulated travel speed of 25 km/h.

Orders progress through:

```text
PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED
```

Cancellation is allowed during `PLACED` and `ACCEPTED`. Cancelled orders remain terminal.

The order lifecycle and delivery estimates are simulated for the assignment.

## Local verification

Run the backend checks from `backend/`:

```powershell
npm test -- --pool=threads --poolOptions.threads.singleThread
npm run build
node scripts/check-dataset.mjs
npm run smoke
npm run cart:order:smoke
npm run confirmation:smoke
npm run group:smoke
npm run conversation:smoke
npm run db:verify
```

Build the frontend from `frontend/`:

```powershell
npm run build
```

Some integration checks require the backend and database to be available. Conversation and evaluation runs use the configured Gemini provider and may consume API quota.

Smoke tests and evaluations create isolated test records. They do not automatically remove those records.

### Recorded verification results

The latest documented code audit reported:

| Check | Result |
|---|---|
| Backend tests | 26 passed across seven files |
| Backend TypeScript build | Passed |
| Frontend production build | Passed |
| Dataset integrity | Passed |
| MCP discovery and tool execution | Passed |
| Cart, budget and order flows | Passed |
| Confirmation expiry, replay and ownership | Passed |
| Concurrent placement | At most one order persisted |
| Group-order API flows | Passed |
| Read-only database integrity | Passed |
| Prisma migration status | Passed |

Database verification confirmed 120 restaurants, 3,000 dishes, 20 restaurants per city and 25 dishes per restaurant. No orphan relationships were found in the dish, cart and group relationships checked.

## Evaluation results

The latest documented evaluation covers **25 sample intent cases** and reports **25/25 heuristic passes**, with zero detected diet, allergen or budget violations.

This result combines an initial run with focused reruns. It is not a single uninterrupted all-pass run against the final implementation.

| Metric | Recorded result |
|---|---|
| Retained intent cases | 25 |
| Heuristic passes | 25 |
| Detected diet, allergen or budget violations | 0 |
| Reported tokens across retained cases | 116,775 |
| Average latency | 9,169 ms |
| P95 latency | 13,513 ms |
| Cost | Unmeasured |

### Evaluation provenance

The initial run covered intents 1–25 and scored 21/25. The scorer missed ordinary expressions of unavailability and valid alternatives. Those patterns were corrected and regression-tested.

Focused reruns addressed cases 5, 10, 12 and 19. Case 10 retains an earlier completed response evaluated by the corrected scorer. A later retry returned Gemini HTTP 503 `UNAVAILABLE`, with the provider reporting high demand. That failed retry is preserved separately.

Case 5’s high-value approval criterion is marked not applicable. The requested paneer biryani was unavailable in Pune, so checkout did not begin. High-value confirmation is checked separately by the MCP smoke flow.

Current audit reports are stored in:

- `backend/evals/report.audit-2026-12-27.json`
- `backend/evals/report.audit-2026-12-27.initial.json`
- `backend/evals/report.audit-2026-12-27.provider-retry.json`

The preserved `backend/evals/report.json` contains a historical 40/40 heuristic result from an earlier code version. It combines a full run with a retry of case 16 and is not final-code verification.

All retained cases in the current audit include usage metadata. Cost remains unmeasured because no billing-rate calculation is configured.

Heuristic results require human review, particularly for ambiguous requests and unavailable catalogue items.

## Known limitations

- Automated browser click-through and desktop/mobile visual verification were not completed during the audit.
- Microphone permissions, recording, transcription, speech playback, group close/copy controls and keyboard interactions require manual browser checks.
- Gemini availability can affect conversation and evaluation runs.
- Test and evaluation records remain in the database unless explicitly cleaned up.
- Local verification does not establish deployed behavior; live URLs above document the supplied deployment addresses, not a health check performed during this audit.

The earlier standalone Windows Prisma TLS error did not reproduce during the latest database and migration-status checks. TLS verification was not disabled.

## Implementation notes

### When Genie asks or acts

Search and recommendations are read-only. Genie asks when a request is ambiguous and can update the cart after a clear item request. Browsing does not authorize order placement.

### Why confirmation is enforced by the backend

The backend ties approval to the current user and cart state. An expired, reused or outdated confirmation cannot authorize a different order. An ordinary “yes” cannot override dietary or allergen restrictions.

### A failure found during development

Trimming a persisted conversation at an arbitrary point could split a Gemini function-call/function-response sequence. Gemini then received invalid history and returned HTTP 400.

History trimming now starts at a safe user-turn boundary, preserving complete tool exchanges. A regression test covers long chained tool histories. Replaying “lemon rice and paneer butter masala” returned catalogue-based availability, alternatives and a clarification about the paneer dish.

See [ARCHITECTURE.md](ARCHITECTURE.md) for further implementation details.

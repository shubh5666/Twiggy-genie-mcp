# Architecture

Twiggy Genie combines a food-ordering backend, an authenticated MCP server and a conversational web application. Users can browse dishes directly or ask Genie to help them find food, manage their cart and place an order.

REST endpoints and MCP tools use the same commerce services. This keeps pricing, dietary restrictions, cart validation and checkout rules consistent across both interfaces.

## System overview

```mermaid
flowchart TD
    UI["React and Vite frontend"]

    subgraph Backend["Express backend"]
        REST["Authenticated REST routes"]
        CHAT["Authenticated streaming chat"]
        AGENT["Gemini agent"]
        CLIENT["Official MCP TypeScript client"]
        MCP["Authenticated Streamable HTTP /mcp"]
        COMMERCE["Shared commerce services"]
        EVENTS["Authenticated order events"]
        PRISMA["Prisma"]

        CHAT --> AGENT
        AGENT --> CLIENT
        CLIENT --> MCP
        REST --> COMMERCE
        MCP --> COMMERCE
        COMMERCE --> PRISMA
        EVENTS --> PRISMA
    end

    UI --> REST
    UI --> CHAT
    UI --> EVENTS
    CHAT -->|"Text and tool events"| UI
    EVENTS -->|"Order status updates"| UI
    PRISMA --> DB[("PostgreSQL / Neon")]
```

## Deployment

The production request path is **Browser → Vercel React/Vite frontend → Render Express backend → Neon PostgreSQL**. The frontend calls the backend using `VITE_API_URL`; the backend applies its `CORS_ORIGINS` allowlist. Gemini runs in the backend, where its tool calls use the backend MCP client. The authenticated Streamable HTTP MCP endpoint and SSE order tracking are also served by the backend. REST routes and MCP tools share commerce services. The browser never receives database credentials or the Gemini API key.

The frontend is maintained in `frontend/`. The Express application, Gemini agent, MCP server, commerce services and Prisma configuration are maintained in `backend/`.

## Authentication and request flow

Requests use bearer tokens to identify the current user. Tokens are randomly generated, stored as SHA-256 hashes and expire after 30 days.

The application supports two ordering paths.

1. **Direct interaction**  
   The frontend calls authenticated REST endpoints for supported actions. These endpoints validate the request and invoke the shared commerce services.

2. **Conversational interaction**  
   The frontend sends a message to the streaming chat endpoint. The Gemini agent uses the official MCP TypeScript client to call the backend’s `/mcp` endpoint with the current user’s bearer token.

External MCP clients can connect to the same endpoint. All paths use the same commerce rules and user ownership checks.

The chat endpoint streams assistant responses and tool activity to the frontend. Order updates use a separate authenticated Server-Sent Events connection.

## MCP tools

The MCP server uses Streamable HTTP and exposes eight tools with typed input and output schemas.

| Tool | Purpose |
|---|---|
| `search_restaurants` | Find restaurants and dishes that match the requested constraints |
| `get_menu` | Retrieve a restaurant’s eligible menu items |
| `add_to_cart` | Add or modify cart items through the supported operations |
| `view_cart` | Retrieve the current cart and calculated totals |
| `preview_order` | Validate the cart and create an expiring order confirmation |
| `place_order` | Place an order using a valid confirmation |
| `track_order` | Retrieve the current status of an owned order |
| `cancel_order` | Cancel an owned order when its status permits cancellation |

## Data model

PostgreSQL stores the catalogue, user preferences and ordering state. Prisma manages database access, the schema and migrations.

| Model | Responsibility |
|---|---|
| `User` | Stores the user’s profile, dietary preferences and ordering constraints |
| `Token` | Stores hashed authentication tokens and their expiry |
| `Restaurant` | Stores restaurant details using the original dataset IDs |
| `Dish` | Stores menu information and its restaurant relationship |
| `Cart` | Stores a user’s current cart and selected restaurant |
| `CartItem` | Stores dish quantities, with one cart line per dish |
| `Confirmation` | Binds an order preview to its user, cart version and profile version |
| `Order` | Stores the confirmed order snapshot and simulator state |
| `GroupOrder` | Represents a shared order with a limited lifetime |
| `GroupItem` | Stores each participant’s selected dishes and quantities |

Conversation state is also persisted so the agent can handle follow-up requests.

The schema and migrations are in `backend/prisma/`. The dataset loader is in `backend/scripts/seed.ts` and preserves the supplied restaurant and dish IDs.

## Agent behavior and guardrails

Gemini receives the user’s request, saved profile constraints and recent-order context. Previous orders help the agent understand requests such as “my usual.” They do not automatically change the cart.

The agent returns user-facing responses in English. Restaurant descriptions are omitted from search and menu responses to reduce exposure to the instructions embedded in some catalogue records.

The backend validates city, restaurant availability, diet, declared allergens and budget during relevant search and cart operations. It checks these conditions again when preparing and placing an order.

Group-order additions are checked against the contributing member’s dietary and allergen restrictions.

These rules are enforced by the commerce services. The agent cannot waive them through a conversational response or tool argument.

## Order preview and confirmation

Checkout begins with `preview_order`. It validates the cart and creates an opaque confirmation ID with a five-minute expiry.

The confirmation is bound to:

- The authenticated user
- The current cart version
- The current profile version

Relevant cart or profile changes invalidate the preview.

`place_order` validates the confirmation and consumes it within a database transaction. Expired, previously used and other-user confirmations are rejected.

Orders above ₹2,000 require a second explicit approval. Changes to the cart require a fresh preview before checkout can continue.

## Order lifecycle and live tracking

The simulator derives order status from elapsed time, using 30-second intervals between stages.

```mermaid
stateDiagram-v2
    PLACED --> ACCEPTED
    ACCEPTED --> PREPARING
    PREPARING --> OUT_FOR_DELIVERY
    OUT_FOR_DELIVERY --> DELIVERED
    PLACED --> CANCELLED
    ACCEPTED --> CANCELLED
```

Cancellation is permitted while an order is `PLACED` or `ACCEPTED`. A cancelled order remains in its terminal state.

The authenticated `/api/orders/:id/events` endpoint streams the order’s current simulator state to its owner.

## Delivery estimates

Delivery ETA combines preparation time with estimated travel time.

Distance is calculated using the Haversine formula and converted to travel time using a simulated speed of 25 km/h.

The calculation uses the restaurant’s coordinates and the user’s saved delivery coordinates. When delivery coordinates are unavailable, it uses the configured city-centre coordinates as the delivery reference.

These estimates support the assignment’s delivery simulation.

## Configuration

Backend configuration is supplied through environment variables.

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | PostgreSQL connection |
| `GEMINI_API_KEY` | Gemini authentication |
| `GEMINI_MODEL` | Model used by the agent |
| `MCP_URL` | Backend MCP endpoint used by the Gemini agent |
| `FRONTEND_URL` | Frontend base URL used in group invitation links |
| `CORS_ORIGINS` | Comma-separated browser origin allowlist; defaults to local Vite origin when unset |

In production, `CORS_ORIGINS` should contain the deployed Vercel frontend origin.

MCP connection and frontend URL settings are also configurable in the backend environment.

Actual environment files remain local and are excluded from public uploads. Example environment files document the required settings without including credentials.

Installation, build, migration and verification commands are documented in the root `README.md`.

## Verification status

Builds and automated checks provide evidence for the implemented backend and integration behavior. They do not establish the appearance or usability of the rendered interface.

Automated browser verification has not been completed. Desktop and mobile layouts, microphone permissions, recording, transcription and speech playback require browser checks.

The `README.md` records the available test results, evaluation provenance and remaining verification limitations.

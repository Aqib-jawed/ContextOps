# API Reference (`docs/API.md`)

The canonical API contract is [server/openapi.yaml](file:///c:/Users/aqib7/Desktop/ContextOps/server/openapi.yaml) (OpenAPI 3.0.3), validated in automated tests with `@apidevtools/swagger-parser`.

- **Interactive Swagger UI:** `GET /api/v1/docs`
- **Raw OpenAPI JSON:** `GET /api/v1/openapi.json`
- **Response envelopes:**
  - Success: `{ "data": ..., "meta"?: { "nextCursor": string | null } }`
  - Error: `{ "error": { "code": string, "message": string, "details"?: ..., "requestId": string } }`
- **Authentication:** `Authorization: Bearer <jwt>` (HS256) for console endpoints.
- **Webhooks:** `POST /api/v1/webhooks/:slug/deployments` and `POST /api/v1/webhooks/:slug/alerts` require:
  - `Content-Type: application/json`
  - `X-ContextOps-Timestamp`: Unix timestamp in seconds
  - `X-ContextOps-Signature`: `v1=<hex>` where `<hex>` is `HMAC-SHA256(webhookSecret, "<timestamp>.<rawBody>")`

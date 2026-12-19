# Architectural Decision Records (ADRs)

## ADR-001: Stack and npm workspaces monorepo
- **Context:** ContextOps is a solo-built MERN + TypeScript app that must stay simple, strictly typed, and easy to explain end-to-end in a live review.
- **Decision:** Use one repository with npm workspaces (`server`, `client`), Express 5 + Mongoose + Zod on the server, and Vite + React + Tailwind CSS on the client. No extra orchestrators (Turborepo/Nx) or external infrastructure (Redis/queues).
- **Consequences:** Single `npm install`, shared lint/format gates, and one CI pipeline. Cross-workspace imports are avoided by keeping `server` and `client` decoupled over HTTP JSON.

## ADR-002: CommonJS output for the server
- **Context:** Node 24 supports ESM, but combining ESM TypeScript with Express 5, Mongoose, `pino-http`, and Vitest/ts-node often causes extension and interop friction (`ERR_MODULE_NOT_FOUND`, CJS default-import quirks).
- **Decision:** Compile `server/` to CommonJS (`"module": "CommonJS"`, `"moduleResolution": "node"`) with `tsc` for production builds and `tsx` for local development watch mode.
- **Consequences:** Zero ESM import-extension churn and predictable runtime behavior with Express ecosystem packages. The client remains standard Vite ESM.

## ADR-003: Standard error envelope and canonical error codes
- **Context:** Clients, webhook callers, and automated tests need predictable error responses and traceable logs without leaking internal stack traces.
- **Decision:** Return every API error as `{ "error": { "code", "message", "details"?, "requestId" } }` using the 13 canonical codes in `AGENTS.md` §6 (`AppError` in `server/src/lib/errors.ts`), handled by one central `errorHandler` middleware. Unknown errors always return `500 INTERNAL` with a generic message.
- **Consequences:** Controllers never write try/catch boilerplate (Express 5 forwards async rejections natively). Every error response correlates directly to server logs via `X-Request-Id`.

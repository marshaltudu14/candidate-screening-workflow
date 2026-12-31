# Web app and public demo

Next.js. Two builds from the same pages:

| Build | Data | Command |
|---|---|---|
| App | the API, proxied from `/api/*` to `API_PROXY_TARGET` (default `http://localhost:8000`) | `npm run dev`, or `npm run build && npm start` |
| Public demo | invented data kept in the visitor's browser; static files in `out/` | `NEXT_PUBLIC_DATA_SOURCE=demo npm run dev`, or `npm run build:demo` |

The public demo is deployed to Vercel as a static build at the root, with no base path; the commands are in
[the project README](../README.md#public-demo-on-vercel).

Checks: `npm run typecheck`, `npm run lint`, `npm test`.

Pages import only `DataSource` (`src/lib/api/client.ts`). `src/lib/api/http.ts` and `src/lib/demo/source.ts` implement it.

`.github/workflows/ci.yml` runs the checks and both builds on every push; it deploys nothing.

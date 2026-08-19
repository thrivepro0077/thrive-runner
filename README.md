# thrive-runner

Headless browser automation engine for an AI business search tool. Given a
job (`query`, `location`, `maxResults`), it runs a headless Chromium session,
discovers matching businesses, and extracts their public listing details
(name, address, phone, rating, hours, etc.).

Runs as a GitHub Actions job, dispatched via `repository_dispatch`. No
database, no stored data, no business logic beyond the search/extract step —
that lives in the private application that triggers each run and receives
the results.

## Running a job

Trigger via `repository_dispatch` with event type `scrape-job` and payload:

```json
{
  "jobId": "...",
  "query": "...",
  "location": "...",
  "maxResults": 60
}
```

Results are written to `output/<jobId>.json` and, if `INGEST_URL` /
`INGEST_TOKEN` repo secrets are set, POSTed to that endpoint.

## Local dev

```bash
npm install
JOB_ID=test QUERY="coffee shops" LOCATION="Coimbatore" npm start
```

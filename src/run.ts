import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { BrowserSession, randomDelay } from "./scraper/browser";
import { discoverPlaces } from "./scraper/search";
import { scrapePlace } from "./scraper/place";
import type { ScrapedPlace } from "./scraper/types";

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required env var: ${name}`);
  return value;
}

async function deliver(
  ingestUrl: string,
  ingestToken: string,
  jobId: string,
  places: ScrapedPlace[],
  done: boolean,
  runId?: string,
): Promise<void> {
  const res = await fetch(ingestUrl, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${ingestToken}`,
      // Bypasses ngrok's free-tier browser-warning interstitial during local dev/testing
      // (a real deploy behind a real domain won't have this page at all).
      "ngrok-skip-browser-warning": "true",
    },
    body: JSON.stringify({ jobId, places, done, ...(runId ? { runId } : {}) }),
  });

  if (!res.ok) {
    throw new Error(`Delivery POST failed: ${res.status} ${await res.text()}`);
  }
}

// GitHub sets this on every Actions job step automatically -- no extra plumbing
// needed on the dispatch side. Reported once, up front, so thrive-scrapper can
// correlate this jobId to the Actions run that's actually processing it and
// detect a stuck job later (crash/timeout/delivery failure with no other
// signal) instead of it sitting on "running" forever with no explanation --
// see thrive-scrapper's src/lib/reconcileJob.ts.
const RUNNER_RUN_ID = process.env.GITHUB_RUN_ID;

async function main() {
  const jobId = requireEnv("JOB_ID");
  const query = requireEnv("QUERY");
  const location = requireEnv("LOCATION");
  const maxResults = parseInt(process.env.MAX_RESULTS ?? "60", 10);
  const ingestUrl = process.env.INGEST_URL;
  const ingestToken = process.env.INGEST_TOKEN;

  // Sent before anything else, even discovery -- if the run crashes/hangs
  // during discoverPlaces (before any place is ever found), this is the only
  // chance thrive-scrapper gets to learn which Actions run owns this job.
  // Best-effort like every other delivery call: a failure here shouldn't abort
  // a scrape that's otherwise about to work.
  console.log(`RUNNER_RUN_ID=${RUNNER_RUN_ID ?? "(unset)"}`);
  if (ingestUrl && ingestToken) {
    try {
      await deliver(ingestUrl, ingestToken, jobId, [], false, RUNNER_RUN_ID);
    } catch (err) {
      console.error("Initial run-started ping failed:", err);
    }
  }

  const session = new BrowserSession();
  const results: ScrapedPlace[] = [];

  try {
    await session.launch();

    const searchPage = await session.newPage();
    let refs;
    try {
      refs = await discoverPlaces(searchPage, query, location, maxResults);
    } finally {
      await searchPage.close();
    }

    for (const ref of refs) {
      const page = await session.newPage();
      let place: ScrapedPlace | null = null;
      try {
        place = await scrapePlace(page, ref);
      } finally {
        await page.close();
      }
      if (place) {
        results.push(place);
        // Deliver this one place immediately, not at the end of the whole job --
        // the dashboard polls every 3s while the job's running, so this is what
        // makes results actually stream in instead of appearing all at once
        // after an 8-15min silent wait. Best-effort: one flaky delivery shouldn't
        // abort a scrape that's otherwise working; the place stays in `results`
        // for the output artifact and the final delivery either way.
        if (ingestUrl && ingestToken) {
          try {
            await deliver(ingestUrl, ingestToken, jobId, [place], false);
          } catch (err) {
            console.error(`Incremental delivery failed for "${place.name}":`, err);
          }
        }
      }
      await randomDelay();
    }
  } finally {
    await session.close();
  }

  await mkdir("output", { recursive: true });
  const outPath = path.join("output", `${jobId}.json`);
  await writeFile(outPath, JSON.stringify({ jobId, places: results }, null, 2));
  console.log(`Found ${results.length} results -> ${outPath}`);

  if (!ingestUrl || !ingestToken) {
    console.log("INGEST_URL/INGEST_TOKEN not set — skipping delivery, results only in output/ artifact");
    return;
  }

  // Final call carries no new places -- every one was already delivered
  // incrementally above -- it exists purely to flip the job to "done".
  await deliver(ingestUrl, ingestToken, jobId, [], true);
  console.log("Delivered results to ingestion endpoint");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

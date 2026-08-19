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

async function main() {
  const jobId = requireEnv("JOB_ID");
  const query = requireEnv("QUERY");
  const location = requireEnv("LOCATION");
  const maxResults = parseInt(process.env.MAX_RESULTS ?? "60", 10);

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
      try {
        const place = await scrapePlace(page, ref);
        if (place) results.push(place);
      } finally {
        await page.close();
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

  const ingestUrl = process.env.INGEST_URL;
  const ingestToken = process.env.INGEST_TOKEN;
  if (!ingestUrl || !ingestToken) {
    console.log("INGEST_URL/INGEST_TOKEN not set — skipping delivery, results only in output/ artifact");
    return;
  }

  const res = await fetch(ingestUrl, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${ingestToken}`,
      // Bypasses ngrok's free-tier browser-warning interstitial during local dev/testing
      // (a real deploy behind a real domain won't have this page at all).
      "ngrok-skip-browser-warning": "true",
    },
    body: JSON.stringify({ jobId, places: results }),
  });

  if (!res.ok) {
    throw new Error(`Delivery POST failed: ${res.status} ${await res.text()}`);
  }
  console.log("Delivered results to ingestion endpoint");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

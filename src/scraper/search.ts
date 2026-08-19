import type { Page } from "playwright";
import { isBlockedUrl, randomDelay } from "./browser";
import type { PlaceRef } from "./types";

const FEED_SELECTOR = 'div[role="feed"]';
const PLACE_LINK_SELECTOR = 'a[href*="/maps/place/"]';
const MAX_STAGNANT_ROUNDS = 4;

export function extractPlaceId(href: string): string | null {
  const match = href.match(/!1s(0x[0-9a-fA-F]+:0x[0-9a-fA-F]+)/);
  return match ? match[1] : null;
}

async function collectRefsFromFeed(page: Page): Promise<PlaceRef[]> {
  const hrefs = await page.$$eval(`${FEED_SELECTOR} ${PLACE_LINK_SELECTOR}`, (anchors) =>
    anchors.map((a) => (a as HTMLAnchorElement).href),
  );
  return hrefs.map((href) => ({ href, placeId: extractPlaceId(href) }));
}

export async function discoverPlaces(
  page: Page,
  query: string,
  location: string,
  maxResults: number,
): Promise<PlaceRef[]> {
  const searchTerm = `${query} ${location}`.trim();
  const url = `https://www.google.com/maps/search/${encodeURIComponent(searchTerm)}`;
  await page.goto(url, { waitUntil: "domcontentloaded" });

  if (isBlockedUrl(page.url())) {
    throw new Error("Blocked by Google during search discovery");
  }

  const feedHandle = await page.waitForSelector(FEED_SELECTOR, { timeout: 15000 }).catch(() => null);

  if (!feedHandle) {
    // Narrow queries sometimes redirect straight to a single place page instead of a feed.
    if (/\/maps\/place\//.test(page.url())) {
      return [{ href: page.url(), placeId: extractPlaceId(page.url()) }];
    }
    return [];
  }

  const seen = new Map<string, PlaceRef>();
  let stagnantRounds = 0;

  while (seen.size < maxResults && stagnantRounds < MAX_STAGNANT_ROUNDS) {
    const refs = await collectRefsFromFeed(page);
    const sizeBefore = seen.size;

    for (const ref of refs) {
      const key = ref.placeId ?? ref.href;
      if (!seen.has(key)) seen.set(key, ref);
    }

    stagnantRounds = seen.size === sizeBefore ? stagnantRounds + 1 : 0;

    await feedHandle.evaluate((el) => el.scrollBy(0, el.scrollHeight));
    await randomDelay();
  }

  return Array.from(seen.values()).slice(0, maxResults);
}

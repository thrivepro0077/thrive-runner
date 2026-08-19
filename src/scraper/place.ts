import type { Page } from "playwright";
import { isBlockedUrl, randomDelay } from "./browser";
import { extractPlaceId } from "./search";
import { parseAddress, computeCid } from "./address";
import type { PlaceRef, ScrapedPlace } from "./types";

interface DomExtract {
  name: string | null;
  address: string | null;
  phone: string | null;
  website: string | null;
  rating: number | null;
  reviewCount: number | null;
  category: string | null;
  plusCode: string | null;
  hoursToday: string | null;
  priceRange: string | null;
  permanentlyClosed: boolean;
  temporarilyClosed: boolean;
  claimed: boolean;
}

// Selectors target Google's stable data-item-id/aria-label attributes rather than
// class names, which Google rotates far more often than these semantic attributes.
async function extractFromDom(page: Page): Promise<DomExtract> {
  // No intermediate named helper functions in this closure: Playwright serializes it via
  // toString() and re-parses it standalone in the page, but tsx/esbuild's compiled output
  // wraps named const functions with a `__name(...)` call defined only in the outer module
  // scope -- that reference dangles once the function runs isolated in the browser context.
  return page.evaluate(() => {
    const name = document.querySelector("h1")?.textContent?.trim() || null;

    const address =
      document
        .querySelector('button[data-item-id="address"]')
        ?.getAttribute("aria-label")
        ?.replace(/^Address:\s*/i, "") ?? null;

    const phone =
      document
        .querySelector('button[data-item-id^="phone:tel:"]')
        ?.getAttribute("aria-label")
        ?.replace(/^Phone:\s*/i, "") ?? null;

    const website =
      (document.querySelector('a[data-item-id="authority"]') as HTMLAnchorElement | null)?.href ?? null;

    const ratingLabel = document.querySelector('div[role="img"][aria-label*="star"]')?.getAttribute("aria-label");
    const ratingMatch = ratingLabel?.match(/([\d.]+)\s*star/i);
    const rating = ratingMatch ? parseFloat(ratingMatch[1]) : null;

    const reviewMatch = ratingLabel?.match(/([\d,]+)\s*review/i);
    const reviewCount = reviewMatch ? parseInt(reviewMatch[1].replace(/,/g, ""), 10) : null;

    const category = document.querySelector('button[jsaction*="category"]')?.textContent?.trim() || null;

    const plusCode =
      document
        .querySelector('button[data-item-id="oloc"]')
        ?.getAttribute("aria-label")
        ?.replace(/^Plus code:\s*/i, "") ?? null;

    const hoursButton = Array.from(document.querySelectorAll("button")).find((el) =>
      /,\s*Copy open hours$/i.test(el.getAttribute("aria-label") || ""),
    );
    const hoursToday = hoursButton?.getAttribute("aria-label")?.replace(/,?\s*Copy open hours$/i, "") ?? null;

    const priceRange =
      Array.from(document.querySelectorAll("span"))
        .map((el) => el.textContent?.trim() ?? "")
        .find((text) => /^\${1,4}(\s?[–-]\s?\${1,4})?$/.test(text)) ?? null;

    const permanentlyClosed = Array.from(document.querySelectorAll("span")).some((el) =>
      /permanently closed/i.test(el.textContent || ""),
    );
    const temporarilyClosed = Array.from(document.querySelectorAll("span")).some((el) =>
      /temporarily closed/i.test(el.textContent || ""),
    );
    const claimed = !Array.from(document.querySelectorAll("button, a")).some((el) =>
      /claim this business/i.test(el.textContent || ""),
    );

    return {
      name,
      address,
      phone,
      website,
      rating,
      reviewCount,
      category,
      plusCode,
      hoursToday,
      priceRange,
      permanentlyClosed,
      temporarilyClosed,
      claimed,
    };
  });
}

function extractLatLng(url: string): { lat: number | null; lng: number | null } {
  // Place detail URLs encode coordinates as `!3d<lat>!4d<lng>` inside the `data=` param;
  // the `@lat,lng,zoom` form only appears on search/map URLs, not place pages.
  const dataMatch = url.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/);
  if (dataMatch) return { lat: parseFloat(dataMatch[1]), lng: parseFloat(dataMatch[2]) };

  const atMatch = url.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/);
  if (atMatch) return { lat: parseFloat(atMatch[1]), lng: parseFloat(atMatch[2]) };

  return { lat: null, lng: null };
}

export async function scrapePlace(page: Page, ref: PlaceRef): Promise<ScrapedPlace | null> {
  await page.goto(ref.href, { waitUntil: "domcontentloaded" });

  if (isBlockedUrl(page.url())) {
    throw new Error("Blocked by Google during place extraction");
  }

  await page.waitForSelector("h1", { timeout: 15000 }).catch(() => null);
  await randomDelay(500, 1500);

  const dom = await extractFromDom(page);
  if (!dom.name) return null;

  const { lat, lng } = extractLatLng(page.url());
  const placeId = ref.placeId ?? extractPlaceId(page.url());
  const { street, city, state, postalCode, countryCode } = parseAddress(dom.address);

  return {
    placeId,
    name: dom.name,
    category: dom.category,
    address: dom.address,
    phone: dom.phone,
    website: dom.website,
    rating: dom.rating,
    reviewCount: dom.reviewCount,
    lat,
    lng,
    mapsUrl: page.url(),
    street,
    city,
    state,
    postalCode,
    countryCode,
    cid: computeCid(placeId),
    plusCode: dom.plusCode,
    hoursToday: dom.hoursToday,
    priceRange: dom.priceRange,
    permanentlyClosed: dom.permanentlyClosed,
    temporarilyClosed: dom.temporarilyClosed,
    claimed: dom.claimed,
  };
}

const COUNTRY_NAME_TO_CODE: Record<string, string> = {
  "united states": "US",
  "united kingdom": "GB",
  india: "IN",
  canada: "CA",
  australia: "AU",
};

export interface ParsedAddress {
  street: string | null;
  city: string | null;
  state: string | null;
  postalCode: string | null;
  countryCode: string | null;
}

// Google's address strings are comma-segmented but format varies a lot by country
// (US "TX 78704" vs Indian 6-digit PIN codes with no country suffix at all), so this is
// a best-effort heuristic, not a real address-parsing library.
export function parseAddress(address: string | null): ParsedAddress {
  const empty: ParsedAddress = { street: null, city: null, state: null, postalCode: null, countryCode: null };
  if (!address) return empty;

  const segments = address
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (segments.length === 0) return empty;

  let countryCode: string | null = null;
  const lastLower = segments[segments.length - 1].toLowerCase();
  if (COUNTRY_NAME_TO_CODE[lastLower]) {
    countryCode = COUNTRY_NAME_TO_CODE[lastLower];
    segments.pop();
  }

  if (segments.length === 0) return { ...empty, countryCode };

  const stateSegment = segments[segments.length - 1];
  const stateMatch = stateSegment.match(/^(.+?)\s+(\d[\d-]{3,7}\d)$/);
  const state = stateMatch ? stateMatch[1] : stateSegment;
  const postalCode = stateMatch ? stateMatch[2] : null;
  segments.pop();

  const street = segments.length > 0 ? segments[0] : null;
  const city = segments.length > 1 ? segments[segments.length - 1] : null;

  return { street, city, state: state || null, postalCode, countryCode };
}

// Apify's decimal "cid" is just the second hex component of the fid ("0x...:0xCID_HEX")
// converted to base 10 -- BigInt is required since these routinely exceed Number.MAX_SAFE_INTEGER.
export function computeCid(placeId: string | null): string | null {
  if (!placeId) return null;
  const match = placeId.match(/:0x([0-9a-fA-F]+)$/);
  if (!match) return null;
  try {
    return BigInt(`0x${match[1]}`).toString(10);
  } catch {
    return null;
  }
}

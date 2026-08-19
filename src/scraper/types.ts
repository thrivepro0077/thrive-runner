export interface PlaceRef {
  href: string;
  placeId: string | null;
}

export interface ScrapedPlace {
  placeId: string | null;
  name: string;
  category: string | null;
  address: string | null;
  phone: string | null;
  website: string | null;
  rating: number | null;
  reviewCount: number | null;
  lat: number | null;
  lng: number | null;
  mapsUrl: string;

  // Derived from fields already scraped above, no extra page interaction.
  street: string | null;
  city: string | null;
  state: string | null;
  postalCode: string | null;
  countryCode: string | null;
  cid: string | null;

  // Extra selectors read from the same place-page load.
  plusCode: string | null;
  hoursToday: string | null;
  priceRange: string | null;
  permanentlyClosed: boolean;
  temporarilyClosed: boolean;
  claimed: boolean;
}

/**
 * Address suggestions for the installation data: OpenStreetMap's Nominatim, limited to the Krasnodar region
 * (Novorossiysk and the nearby towns). It needs no key; what is typed is sent to that public service.
 */
const NOMINATIM_URL = "https://nominatim.openstreetmap.org/search";
// west, north, east, south of the Krasnodar region
const REGION_VIEWBOX = "36.7,46.9,41.5,43.3";
const MAX_SUGGESTIONS = 6;

interface NominatimAddress {
  road?: string;
  pedestrian?: string;
  house_number?: string;
  city?: string;
  town?: string;
  village?: string;
  suburb?: string;
}

interface NominatimResult {
  display_name: string;
  address?: NominatimAddress;
}

/** "ул. Ленина, 5, Новороссийск": the street, the house and the town, without the region and the postcode. */
export const formatNominatimAddress = (result: NominatimResult): string => {
  const a = result.address ?? {};
  const street = a.road ?? a.pedestrian;
  const town = a.city ?? a.town ?? a.village ?? a.suburb;
  const parts = [street, a.house_number, town].filter(Boolean);
  if (street && parts.length > 1) return parts.join(", ");
  return result.display_name.split(",").slice(0, 3).join(",").trim();
};

export const searchAddresses = async (
  query: string,
  signal?: AbortSignal,
): Promise<string[]> => {
  const params = new URLSearchParams({
    format: "jsonv2",
    q: query,
    countrycodes: "ru",
    addressdetails: "1",
    limit: String(MAX_SUGGESTIONS),
    "accept-language": "ru",
    viewbox: REGION_VIEWBOX,
    bounded: "1",
  });
  const response = await fetch(`${NOMINATIM_URL}?${params.toString()}`, {
    signal,
  });
  if (!response.ok) return [];
  const results = (await response.json()) as NominatimResult[];
  return Array.from(new Set(results.map(formatNominatimAddress)));
};

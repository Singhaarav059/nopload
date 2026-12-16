// The homepage, directory, and command menu share the same lazy catalogue.
// A rejection is not cached, so an offline or failed load can be retried.
import type { KitMeta } from "./index";

const requests = new Map<string, Promise<KitMeta[]>>();
export function loadKitCatalog(url: string): Promise<KitMeta[]> {
  const cached = requests.get(url);
  if (cached) return cached;
  const request = fetch(url).then(async (response) => {
    if (!response.ok) throw new Error(`Search index: ${response.status}`);
    const data: unknown = await response.json();
    if (!Array.isArray(data)) throw new Error("Invalid search index");
    return data as KitMeta[];
  });
  requests.set(url, request);
  void request.catch(() => {
    if (requests.get(url) === request) requests.delete(url);
  });
  return request;
}

const HATCHABLE_ORIGIN = "https://goldline-barber.hatchable.site";

export default {
  async fetch(request, env) {
    const incoming = new URL(request.url);
    const isBackendRequest =
      incoming.pathname === "/api" ||
      incoming.pathname.startsWith("/api/") ||
      incoming.pathname.startsWith("/__hatchable/");

    if (isBackendRequest) {
      // Keep the original path, query string, method, headers and body.
      // Hatchable remains responsible for the API, events and database.
      const upstreamUrl = new URL(
        incoming.pathname + incoming.search,
        HATCHABLE_ORIGIN
      );
      const upstreamRequest = new Request(upstreamUrl.toString(), request);
      return fetch(upstreamRequest);
    }

    // All other requests are served from this repository's public/ folder.
    return env.ASSETS.fetch(request);
  },
};

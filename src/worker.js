const HATCHABLE_ORIGIN = "https://goldline-barber.hatchable.site";

export default {
  async fetch(request, env) {
    const incoming = new URL(request.url);

    // Serve the new barber illustration from the published Hatchable asset
    // through this Worker, so app icons remain same-origin for browsers/PWAs.
    if (incoming.pathname === "/assets/chris-barber-icon.png") {
      const iconUrl = new URL("/assets/chris-barber-icon.png", HATCHABLE_ORIGIN);
      const iconRequest = new Request(iconUrl.toString(), request);
      const response = await fetch(iconRequest);
      const headers = new Headers(response.headers);
      headers.set("Cache-Control", "public, max-age=86400");
      return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
    }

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
// Countries where starting rounds, actions and sell-backs are refused when
// GEO_BLOCK=enforce (ISO 3166-1 alpha-2, matched against Cloudflare's
// CF-IPCountry header). Carried over from the old Worker's geo-block.json:
// it is an example list — the final list comes from legal counsel before launch.
export const BLOCKED_COUNTRIES: readonly string[] = ['TW', 'AU', 'US', 'BE', 'NL'];

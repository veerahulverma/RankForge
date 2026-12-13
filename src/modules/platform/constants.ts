/**
 * Values the server validates against and the admin screens offer. Kept in one place, free of server
 * code, so both sides import the same list instead of each keeping a copy.
 */
export const BILLING_CYCLES = ["monthly", "quarterly", "annual", "lifetime", "none"] as const;
export const LIMIT_PERIODS = ["request", "minute", "hour", "day", "week", "month", "billing_cycle", "lifetime"] as const;
export const ROUTING_STRATEGIES = ["priority", "round_robin", "weighted", "lowest_cost", "fastest", "highest_quota", "manual"] as const;
export type RoutingStrategy = (typeof ROUTING_STRATEGIES)[number];
/** Most keywords accepted by one "add to list" or "remove from list" request (a request-size guard, not a plan limit). */
export const MAX_KEYWORDS_PER_REQUEST = 1000;

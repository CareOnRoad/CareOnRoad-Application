import { createDefaultPlacesRouteHandlers } from "@/features/places/places.route-handlers";

export const runtime = "nodejs";

export function GET(request: Request) {
  return createDefaultPlacesRouteHandlers().directions(request);
}

"use client";

import { installQuietRoute } from "./route";

// Imported first by the providers so the route is in place before any library makes a request.
installQuietRoute();

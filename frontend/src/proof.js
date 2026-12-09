// Proof of visit: where the phone was when the ASHA confirmed the visit.
// The time is the visit's confirmed_at; this adds the place. It works offline (GPS needs no internet)
// and never blocks saving: no permission, no fix or a slow fix just records why there is no place.
// Pure helpers, tested in frontend/tests/proof.test.mjs.

const PLACE_TIMEOUT_MS = 8000;

/** Ask the phone for its location once. Resolves (never rejects) to {place, lat?, lon?, accuracy_m?}. */
export function getPlace({ geo = globalThis.navigator?.geolocation, timeoutMs = PLACE_TIMEOUT_MS } = {}) {
  if (!geo?.getCurrentPosition) return Promise.resolve({ place: "unavailable" });
  return new Promise((resolve) => {
    let settled = false;
    const finish = (p) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(p);
    };
    // Some browsers never call back when the permission prompt is ignored: give up ourselves too.
    const timer = setTimeout(() => finish({ place: "timeout" }), timeoutMs + 1000);
    try {
      geo.getCurrentPosition(
        (pos) => finish(placeFrom(pos.coords)),
        (err) => finish({ place: err?.code === 1 ? "denied" : err?.code === 3 ? "timeout" : "unavailable" }),
        { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 120000 },
      );
    } catch {
      finish({ place: "unavailable" });
    }
  });
}

/** GPS coordinates rounded to about 1 m; accuracy in whole metres. */
export function placeFrom(coords) {
  const lat = Number(coords?.latitude);
  const lon = Number(coords?.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return { place: "unavailable" };
  const acc = Number(coords.accuracy);
  return {
    place: "gps",
    lat: Math.round(lat * 1e5) / 1e5,
    lon: Math.round(lon * 1e5) / 1e5,
    accuracy_m: Number.isFinite(acc) ? Math.min(100000, Math.max(0, Math.round(acc))) : null,
  };
}

export const hasPlace = (proof) => proof?.place === "gps" && Number.isFinite(proof.lat) && Number.isFinite(proof.lon);

const WHY_NOT = {
  denied: "location permission was off",
  timeout: "no GPS fix in time",
  unavailable: "location not available on this phone",
};

/** One line for the screen, e.g. "Place saved (±20 m)" or "No place: location permission was off". */
export function proofText(proof) {
  if (!proof) return "No time or place recorded (sent before this feature)";
  if (hasPlace(proof)) return `Place saved${proof.accuracy_m != null ? ` (±${proof.accuracy_m} m)` : ""}`;
  return `No place: ${WHY_NOT[proof.place] ?? "unknown"}`;
}

/** Map link for the supervisor (OpenStreetMap, no key needed). */
export const mapLink = (proof) => (hasPlace(proof) ? `https://www.openstreetmap.org/?mlat=${proof.lat}&mlon=${proof.lon}#map=17/${proof.lat}/${proof.lon}` : null);

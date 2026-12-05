// Car display (fork addition, not part of upstream NeonPlan 3D): a glass card over a parking spot with the car's
// live state as plain text – state of charge, range, lock, windows, tire warning, and distance and compass
// direction from home while the car is away. Own code; it reads the plan and Home Assistant states only and
// sends no commands. It stays quiet where the shop's Car Pro add-on is active, so the two never show twice.
//
// Configured on the parking spot, in its `car` block (the backend keeps extra keys there):
//   car: { display: true, tracker, soc, range, lock, windows, windows_closed_state ("on"), tire, zone ("zone.home") }

import type { Building, Furniture } from "./model.ts";
import type { CardRow, ModuleCard } from "./modules.ts";
import type { HomeAssistant } from "./types.ts";

export interface CarDisplayConfig {
  display?: boolean;
  tracker?: string | null;
  soc?: string | null;
  range?: string | null;
  lock?: string | null;
  windows?: string | null;
  windows_closed_state?: string | null;
  tire?: string | null;
  zone?: string | null;
}

const OK = "#00e5a0";
const ALERT = "#ff4d4d";
const WARN = "#ffc83d";
const GREY = "#8a93a6";
const COMPASS = ["N", "NO", "O", "SO", "S", "SW", "W", "NW"];
const COMPASS_EN = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];

type State = HomeAssistant["states"][string];

function ref(id: string | null | undefined): string | null {
  return id && id !== "none" ? id : null;
}

function bad(st: State | undefined): boolean {
  return !st || st.state === "unavailable" || st.state === "unknown";
}

function num(st: State | undefined): number | null {
  if (bad(st)) return null;
  const v = Number(st!.state);
  return Number.isFinite(v) ? v : null;
}

/** The display's settings of a parking spot, or null when the spot has none. */
export function carDisplayConfig(f: Furniture): CarDisplayConfig | null {
  if (f.type !== "parking" || !f.car) return null;
  const cfg = f.car as CarDisplayConfig;
  return cfg.display ? cfg : null;
}

/** Great-circle distance in metres and the compass bearing (degrees from north) from a to b. */
export function distanceAndBearing(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): { dist: number; bearing: number } {
  const R = 6371000;
  const rad = (d: number) => (d * Math.PI) / 180;
  const p1 = rad(lat1),
    p2 = rad(lat2),
    dp = rad(lat2 - lat1),
    dl = rad(lon2 - lon1);
  const a =
    Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  const dist = 2 * R * Math.asin(Math.sqrt(a));
  const y = Math.sin(dl) * Math.cos(p2);
  const x =
    Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl);
  return { dist, bearing: ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360 };
}

export function compass(bearing: number, de: boolean): string {
  return (de ? COMPASS : COMPASS_EN)[Math.round(bearing / 45) % 8];
}

export function formatDistance(m: number, de: boolean): string {
  if (m < 1000) return `${Math.round(m / 10) * 10} m`;
  const km = (m / 1000).toFixed(m < 10000 ? 1 : 0);
  return `${de ? km.replace(".", ",") : km} km`;
}

/** The text a spot's card shows; pure, so it can be tested without a view. */
export function carDisplayCard(
  hass: HomeAssistant,
  floorId: string,
  f: Furniture,
  cfg: CarDisplayConfig,
  de: boolean,
): ModuleCard {
  const st = (id: string | null | undefined) => {
    const r = ref(id);
    return r ? hass.states[r] : undefined;
  };
  const tracker = st(cfg.tracker);
  const zone = st(cfg.zone ?? "zone.home");
  const home = tracker?.state === "home";
  const soc = num(st(cfg.soc));
  const rangeSt = st(cfg.range);
  const range = num(rangeSt);
  const lockSt = st(cfg.lock);
  const locked = bad(lockSt) ? null : lockSt!.state === "locked";
  const winSt = st(cfg.windows);
  const windowsClosed = bad(winSt)
    ? null
    : winSt!.state === (cfg.windows_closed_state ?? "on");
  const tireSt = st(cfg.tire);
  const tire = bad(tireSt) ? null : tireSt!.state === "on";

  const rows: CardRow[] = [];
  if (soc !== null)
    rows.push({
      label: de ? "Akku" : "Battery",
      value: `${Math.round(soc)} %`,
      color: soc < 20 ? WARN : OK,
      at: Math.max(0, Math.min(100, soc)),
      fill: true,
    });
  if (range !== null)
    rows.push({
      label: de ? "Reichweite" : "Range",
      value: `${Math.round(range)} ${String(rangeSt?.attributes?.unit_of_measurement ?? "km")}`,
    });
  rows.push({
    label: de ? "Schloss" : "Lock",
    value:
      locked === null
        ? "?"
        : locked
          ? de
            ? "verriegelt"
            : "locked"
          : de
            ? "OFFEN"
            : "UNLOCKED",
    color: locked === false ? ALERT : locked ? OK : GREY,
  });
  if (windowsClosed !== null)
    rows.push({
      label: de ? "Fenster" : "Windows",
      value: windowsClosed ? (de ? "zu" : "closed") : de ? "offen" : "open",
      color: windowsClosed ? OK : ALERT,
    });
  if (tire !== null)
    rows.push({
      label: de ? "Reifen" : "Tires",
      value: tire ? (de ? "prüfen" : "check") : "ok",
      color: tire ? WARN : OK,
    });

  let where: string | null = null;
  const ta = tracker?.attributes ?? {};
  const za = zone?.attributes ?? {};
  if (typeof ta.latitude === "number" && typeof za.latitude === "number") {
    const d = distanceAndBearing(
      za.latitude as number,
      za.longitude as number,
      ta.latitude as number,
      ta.longitude as number,
    );
    where = `${formatDistance(d.dist, de)} ${compass(d.bearing, de)}`;
  }
  if (!home && where)
    rows.push({ label: de ? "Entfernung" : "Distance", value: where });

  const alert = locked === false || windowsClosed === false;
  const warn = tire === true || (soc !== null && soc < 20);
  const status = bad(tracker)
    ? { text: de ? "Standort unbekannt" : "Location unknown", color: GREY }
    : home
      ? {
          text: de ? "zu Hause" : "at home",
          color: alert ? ALERT : warn ? WARN : OK,
        }
      : {
          text: de ? "unterwegs" : "away",
          color: alert ? ALERT : warn ? WARN : GREY,
        };
  return {
    id: `car-display:${f.id}`,
    anchor: { floorId, furnitureId: f.id },
    icon: "🚗",
    title: f.name || (de ? "Auto" : "Car"),
    live: soc !== null ? `${Math.round(soc)} %` : undefined,
    liveColor: status.color,
    status: {
      icon: home ? "🏠" : "📍",
      text: status.text,
      color: status.color,
    },
    rows,
  };
}

/** Cards for every parking spot with the display switched on. */
export function carDisplayCards(
  hass: HomeAssistant,
  building: Building,
  carPro: boolean,
): ModuleCard[] {
  if (carPro) return [];
  const de = (hass.language ?? "en").startsWith("de");
  return building.floors.flatMap((floor) =>
    floor.furniture.flatMap((f) => {
      const cfg = carDisplayConfig(f);
      return cfg ? [carDisplayCard(hass, floor.id, f, cfg, de)] : [];
    }),
  );
}

/** The entities the display reads: the view redraws when one of them changes. */
export function carDisplayWatched(building: Building): string[] {
  return building.floors.flatMap((floor) =>
    floor.furniture.flatMap((f) => {
      const cfg = carDisplayConfig(f);
      if (!cfg) return [];
      return [
        cfg.tracker,
        cfg.soc,
        cfg.range,
        cfg.lock,
        cfg.windows,
        cfg.tire,
        cfg.zone ?? "zone.home",
      ]
        .map(ref)
        .filter((id): id is string => !!id);
    }),
  );
}

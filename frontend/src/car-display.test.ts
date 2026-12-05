import assert from "node:assert/strict";
import { test } from "node:test";
import {
  carDisplayCards,
  carDisplayWatched,
  compass,
  distanceAndBearing,
  formatDistance,
} from "./car-display.ts";
import { newFloor, type Building, type Furniture } from "./model.ts";
import type { HomeAssistant } from "./types.ts";

function st(
  entity_id: string,
  state: string,
  attributes: Record<string, unknown> = {},
) {
  return {
    entity_id,
    state,
    attributes,
    last_changed: "",
    last_updated: "",
    context: { id: "" },
  };
}

function setup(car: Record<string, unknown>, states: ReturnType<typeof st>[]) {
  const floor = newFloor("f", "F", 0);
  floor.furniture.push({
    id: "spot",
    type: "parking",
    x: 0,
    z: 0,
    rotation: 0,
    w: 2.6,
    d: 5.2,
    h: 0.02,
    name: "Car",
    car,
  } as unknown as Furniture);
  const building = { floors: [floor] } as unknown as Building;
  const hass = {
    language: "en",
    states: Object.fromEntries(states.map((s) => [s.entity_id, s])),
  } as unknown as HomeAssistant;
  return { building, hass, floor };
}

const CFG = {
  display: true,
  tracker: "device_tracker.car",
  soc: "sensor.soc",
  range: "sensor.range",
  lock: "lock.car",
  windows: "binary_sensor.win",
  tire: "binary_sensor.tire",
};
const HOME = { latitude: 48.0, longitude: 9.0 };

test("no card without display: true or with Car Pro", () => {
  const { building, hass } = setup({ ...CFG, display: false }, []);
  assert.deepEqual(carDisplayCards(hass, building, false), []);
  const b2 = setup(CFG, []);
  assert.deepEqual(carDisplayCards(b2.hass, b2.building, true), []);
});

test("car at home: rows for charge, range, lock, windows and tires, no distance", () => {
  const { building, hass, floor } = setup(CFG, [
    st("device_tracker.car", "home", HOME),
    st("zone.home", "0", HOME),
    st("sensor.soc", "54", { unit_of_measurement: "%" }),
    st("sensor.range", "306", { unit_of_measurement: "km" }),
    st("lock.car", "unlocked"),
    st("binary_sensor.win", "on"),
    st("binary_sensor.tire", "off"),
  ]);
  const [card] = carDisplayCards(hass, building, false);
  assert.equal(card.anchor.furnitureId, "spot");
  assert.equal(card.anchor.floorId, floor.id);
  const rows = Object.fromEntries(
    (card.rows ?? []).map((r) => [r.label, r.value]),
  );
  assert.deepEqual(rows, {
    Battery: "54 %",
    Range: "306 km",
    Lock: "UNLOCKED",
    Windows: "closed",
    Tires: "ok",
  });
  assert.equal(card.status?.text, "at home");
  assert.equal(card.status?.color, "#ff4d4d");
});

test("car away: distance and direction from home", () => {
  const { building, hass } = setup(CFG, [
    st("device_tracker.car", "not_home", { latitude: 48.5, longitude: 9.0 }),
    st("zone.home", "0", HOME),
    st("lock.car", "locked"),
  ]);
  const [card] = carDisplayCards(hass, building, false);
  const dist = card.rows?.find((r) => r.label === "Distance");
  assert.equal(dist?.value, "56 km N");
  assert.equal(card.status?.text, "away");
});

test("helpers", () => {
  const d = distanceAndBearing(48, 9, 48, 10);
  assert.ok(Math.abs(d.dist - 74400) < 500);
  assert.equal(compass(d.bearing, true), "O");
  assert.equal(formatDistance(1234, true), "1,2 km");
  assert.equal(formatDistance(850, false), "850 m");
});

test("watched entities include zone.home", () => {
  const { building } = setup(CFG, []);
  assert.ok(carDisplayWatched(building).includes("zone.home"));
  assert.ok(carDisplayWatched(building).includes("binary_sensor.tire"));
});

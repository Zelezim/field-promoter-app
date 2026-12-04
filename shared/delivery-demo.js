// Fictional open orders and trucks for the delivery planner demo.
// Same shape the nightly job loads: orders without an authorized invoice, not deleted,
// not on a load that already left, placed in the last 60 days.
import fixture from "./fixture.json" with { type: "json" };
import { addDays } from "./dates.js";

export const SECTORS = {
  "Serra Clara": "Setor 01 · Serra Clara",
  "Vila Aurora": "Setor 01 · Serra Clara",
  "Km 12": "Setor 01 · Serra Clara",
  "Ribeirão das Flores": "Setor 02 · Ribeirão",
  "Porto Leite": "Setor 03 · Porto Leite",
  "Santa Margarida": "Setor 03 · Porto Leite",
};

export const TRUCKS = [
  { id: "truck_light", label: "Baú Leve", capacityKg: 4500, color: "#a33b2b", note: "Small box truck, daily city runs." },
  { id: "truck_blue", label: "Truck Azul", capacityKg: 12000, color: "#2c5aa0", note: "Largest truck: wholesale and long runs." },
  { id: "truck_toco", label: "Toco 9 t", capacityKg: 9000, color: "#6b4fa0", note: "Mid-size truck for mixed runs." },
];

// [store, days from demo day for departure (null = only the order date), order-date offset, lines [sku, qty]]
const PLAN = [
  ["store_atacado_porto", 1, -1, [["VV-LEI-1000", 900], ["VV-LEZ-1000", 240], ["VV-PRA-400", 180]]],
  ["store_estrela", 1, -1, [["VV-LEI-1000", 420], ["VV-REQ-220", 300], ["VV-MUS-150", 200]]],
  ["store_serra_clara", 1, 0, [["VV-FRE-500", 160], ["VV-LEI-1000", 360], ["VV-MAN-200", 120]]],
  ["store_super_ribeiro", 1, -1, [["VV-LEI-1000", 480], ["VV-BLC-1000", 120], ["VV-REQ-220", 140]]],
  ["store_vila_aurora", 1, 0, [["VV-LEI-1000", 300], ["VV-LED-1000", 96], ["VV-FRE-500", 80]]],
  ["store_hortifruti", 1, 0, [["VV-FRE-500", 60], ["VV-MAN-200", 48], ["VV-BLM-200", 120]]],
  ["store_trevo", 1, 0, [["VV-BLM-200", 144], ["VV-LEI-1000", 72]]],
  ["store_padaria_aurora", 1, 0, [["VV-MAN-200-U", 60], ["VV-REQ-220", 48], ["VV-LEI-1000", 96]]],
  ["store_mini_nova", 1, 0, [["VV-LEI-1000", 120], ["VV-REQ-180-L", 36]]],
  ["store_emporio_flores", 2, 0, [["VV-PRA-400", 40], ["VV-FRE-500", 50], ["VV-MAN-200", 30]]],
  ["store_margarida", 2, 0, [["VV-LEI-1000", 240], ["VV-LEZ-1000", 96], ["VV-REQ-220", 60]]],
  ["store_km12", 2, 0, [["VV-LEI-1000", 180], ["VV-BLC-1000", 48]]],
  ["store_atacado_porto", 2, 0, [["VV-LEI-1000", 1200], ["VV-LED-1000", 300]]],
  // Old pending orders: still no invoice, departure more than 3 days ago.
  ["store_super_ribeiro", -8, -9, [["VV-PRA-400", 120], ["VV-MUS-150", 160]]],
  ["store_margarida", -6, -7, [["VV-FRE-500", 90]]],
  // Only an order date (no departure set yet).
  ["store_serra_clara", null, -5, [["VV-BLC-1000", 60], ["VV-REQ-220", 72]]],
];

const STATUS = ["01", "02"];

export function demoOrders(data = fixture) {
  const products = Object.fromEntries(data.products.map((p) => [p.sku, p]));
  return PLAN.map(([storeId, dep, placed, lines], i) => {
    const items = lines.map(([sku, qty]) => ({
      sku, name: products[sku].name, nameEn: products[sku].nameEn, qty, kg: Math.round(qty * products[sku].weightKg * 10) / 10,
    }));
    const kg = Math.round(items.reduce((s, it) => s + it.kg, 0));
    return {
      id: `PV-${String(48100 + i * 7)}`,
      storeId,
      orderDate: addDays(data.demoToday, placed),
      departureDate: dep == null ? null : addDays(data.demoToday, dep),
      status: STATUS[i % 2],
      kg,
      volumes: Math.ceil(items.reduce((s, it) => s + it.qty, 0) / 12),
      items,
    };
  });
}

/** Customers whose address was never geocoded: they get delivered but cannot be placed on the map. */
const UNLOCATED = new Set(["store_km12"]);

export function deliveryStores(data = fixture) {
  return Object.fromEntries(data.stores.map((s) => [
    s.id,
    { ...s, sector: SECTORS[s.city] || s.city, ...(UNLOCATED.has(s.id) ? { lat: null, lng: null } : {}) },
  ]));
}

/**
 * Demo ERP for re-deliveries: orders that already have an invoice and came back. `erp` is what the nightly job
 * reads for the end rule (current load and when it left); `order` is the open-order record it adds to the planner.
 */
export function redeliveryPool(data = fixture) {
  const products = Object.fromEntries(data.products.map((p) => [p.sku, p]));
  const make = (id, storeId, lines, erp) => {
    const items = lines.map(([sku, qty]) => ({
      sku, name: products[sku].name, nameEn: products[sku].nameEn, qty, kg: Math.round(qty * products[sku].weightKg * 10) / 10,
    }));
    return {
      erp,
      order: {
        id: `PV-${id}`, storeId, orderDate: addDays(data.demoToday, -3), departureDate: addDays(data.demoToday, 0), status: "01",
        kg: Math.round(items.reduce((s, it) => s + it.kg, 0)),
        volumes: Math.ceil(items.reduce((s, it) => s + it.qty, 0) / 12), items,
      },
    };
  };
  return {
    48301: make("48301", "store_serra_clara", [["VV-LEI-1000", 96], ["VV-REQ-220", 36]], { loadId: 7120, loadDeparted: addDays(data.demoToday, -2) }),
    48302: make("48302", "store_hortifruti", [["VV-FRE-500", 40]], { loadId: 7121, loadDeparted: addDays(data.demoToday, -2) }),
  };
}

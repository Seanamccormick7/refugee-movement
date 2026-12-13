export async function loadData() {
  const [flows, countries, world] = await Promise.all([
    d3.csv("refugee_flows.csv", d3.autoType),
    d3.csv("countries.csv"),
    d3.json("world.geojson")
  ]);
  return {flows, countries, world};
}

export function readParams() {
  const p = new URLSearchParams(location.search);
  const origin = p.get("origin");
  const years = (p.get("years") || "").split("-").map(Number);
  return {
    origin: origin ? origin.toUpperCase() : undefined,
    range: years.length === 2 && years.every(Number.isFinite) ? years : undefined
  };
}

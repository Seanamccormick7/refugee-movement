export function refugeeExplorer(flows, countries, world, options = {}) {
  const width = 960;
  const mapWidth = 620;
  const mapHeight = 330;
  const barWidth = 320;
  const barHeight = 380;
  const timeHeight = 160;
  const startYear = 1980;
  const endYear = 2025;

  const nameOf = new Map(countries.map(d => [d.iso, d.name]));
  const shortOf = new Map(countries.map(d => [d.iso, d.short]));
  const shortName = iso => shortOf.get(iso) || iso;
  const byOrigin = d3.group(flows, d => d.origin);
  const fmt = v => v >= 1000 ? d3.format(".3~s")(v).replace("G", "B") : d3.format(",.0f")(v);

  const series = (iso, withAsylum) => {
    const totals = d3.rollup(byOrigin.get(iso), v => d3.sum(v, r => r.refugees + (withAsylum ? r.asylum_seekers : 0)), r => r.year);
    return d3.range(startYear, endYear + 1).map(year => ({year, value: totals.get(year) || 0}));
  };

  const origins = Array.from(byOrigin.keys())
    .filter(iso => iso !== "UNK" && iso !== "XXA" && nameOf.has(iso))
    .filter(iso => d3.max(series(iso, false), d => d.value) >= 1000)
    .sort((a, b) => d3.ascending(shortName(a), shortName(b)));
  const originSet = new Set(origins);

  const state = {origin: originSet.has(options.origin) ? options.origin : "SYR", range: [startYear, endYear], measure: "mean", asylum: false, hover: null};
  let current = new Map();
  let timeline = [];

  const color = d3.scaleThreshold()
    .domain([1000, 10000, 50000, 100000, 500000, 1000000])
    .range(d3.schemeOrRd[7]);
  const noneColor = "#e3e3e3";
  const originColor = "steelblue";

  const root = d3.create("div")
    .style("font", "12px sans-serif")
    .style("max-width", `${width}px`)
    .style("position", "relative");

  root.append("h2")
    .style("margin", "0 0 4px")
    .style("font", "bold 20px sans-serif")
    .text("Where did refugees from each country go, and when?");
  root.append("p")
    .style("margin", "0 0 10px")
    .style("color", "#555")
    .style("max-width", "760px")
    .text("Choose a country of origin from the menu or click it on the map. Drag across the timeline to pick a range of years. The map and the ranking show where that group was living during those years, and the years stay selected when you switch countries so groups can be compared.");

  const controls = root.append("div")
    .style("display", "flex")
    .style("flex-wrap", "wrap")
    .style("gap", "18px")
    .style("align-items", "center")
    .style("margin-bottom", "8px");

  const originLabel = controls.append("label").text("Country of origin ");
  const select = originLabel.append("select")
    .on("change", event => setOrigin(event.target.value));
  select.selectAll("option")
    .data(origins)
    .join("option")
    .attr("value", d => d)
    .text(d => shortName(d));

  const measureGroup = controls.append("span");
  measureGroup.append("span").text("Show ");
  for (const [value, label] of [["mean", "average per year"], ["max", "peak year"]]) {
    const option = measureGroup.append("label").style("margin-right", "8px");
    option.append("input")
      .attr("type", "radio")
      .attr("name", "measure")
      .attr("value", value)
      .property("checked", value === state.measure)
      .on("change", () => { state.measure = value; update(); });
    option.append("span").text(` ${label}`);
  }

  const asylumLabel = controls.append("label");
  asylumLabel.append("input")
    .attr("type", "checkbox")
    .on("change", event => {
      state.asylum = event.target.checked;
      drawTimeline();
      update();
    });
  asylumLabel.append("span").text(" Include asylum seekers");

  const row = root.append("div")
    .style("display", "flex")
    .style("flex-wrap", "wrap")
    .style("gap", "20px");

  const mapSvg = row.append("svg")
    .attr("width", mapWidth)
    .attr("height", mapHeight + 46)
    .attr("viewBox", [0, 0, mapWidth, mapHeight + 46])
    .style("max-width", "100%")
    .style("height", "auto");

  const projection = d3.geoEqualEarth().fitExtent([[4, 4], [mapWidth - 4, mapHeight - 4]], {type: "Sphere"});
  const path = d3.geoPath(projection);

  mapSvg.append("path")
    .attr("d", path({type: "Sphere"}))
    .attr("fill", "#f3f6f8")
    .attr("stroke", "#ccc");
  mapSvg.append("path")
    .attr("d", path(d3.geoGraticule10()))
    .attr("fill", "none")
    .attr("stroke", "#e4e9ec");

  const countryPaths = mapSvg.append("g")
    .selectAll("path")
    .data(world.features)
    .join("path")
    .attr("d", path)
    .attr("fill", noneColor)
    .attr("stroke", "white")
    .attr("stroke-width", 0.4)
    .style("cursor", d => originSet.has(d.properties.iso) ? "pointer" : null)
    .on("click", (event, d) => { if (originSet.has(d.properties.iso)) setOrigin(d.properties.iso); })
    .on("pointerenter", (event, d) => { state.hover = d.properties.iso; highlight(); })
    .on("pointermove", (event, d) => showTip(event, d.properties.iso, d.properties.name))
    .on("pointerleave", () => { state.hover = null; highlight(); hideTip(); });

  const legend = mapSvg.append("g").attr("transform", `translate(10,${mapHeight + 12})`);
  const legendItems = [
    {fill: originColor, label: "Origin"},
    {fill: noneColor, label: "None"},
    ...color.range().map((c, i) => ({fill: c, label: i === 0 ? "<1K" : `${fmt(color.domain()[i - 1])}+`}))
  ];
  legend.selectAll("g")
    .data(legendItems)
    .join("g")
    .attr("transform", (d, i) => `translate(${i * 64},0)`)
    .call(g => g.append("rect").attr("width", 14).attr("height", 12).attr("fill", d => d.fill).attr("stroke", "#bbb").attr("stroke-width", 0.5))
    .call(g => g.append("text").attr("x", 18).attr("y", 10).text(d => d.label));
  const legendNote = mapSvg.append("text")
    .attr("x", 10)
    .attr("y", mapHeight + 40)
    .attr("fill", "#666");

  const barSvg = row.append("svg")
    .attr("width", barWidth)
    .attr("height", barHeight)
    .attr("viewBox", [0, 0, barWidth, barHeight])
    .style("max-width", "100%")
    .style("height", "auto");
  const barTitle = barSvg.append("text").attr("x", 0).attr("y", 14).attr("font-weight", "bold").attr("font-size", 13);
  const barSubtitle = barSvg.append("text").attr("x", 0).attr("y", 30).attr("fill", "#666");
  const barMargin = {top: 44, right: 12, left: 128};
  const bx = d3.scaleLinear().range([barMargin.left, barWidth - barMargin.right]);
  const by = d3.scaleBand().range([barMargin.top, barHeight - 6]).padding(0.18);
  const barGroup = barSvg.append("g");

  const timeSvg = root.append("svg")
    .attr("width", width)
    .attr("height", timeHeight)
    .attr("viewBox", [0, 0, width, timeHeight])
    .style("max-width", "100%")
    .style("height", "auto")
    .style("margin-top", "6px");
  const tm = {top: 30, right: 20, bottom: 24, left: 52};
  const tx = d3.scaleLinear().domain([startYear - 0.5, endYear + 0.5]).range([tm.left, width - tm.right]);
  const ty = d3.scaleLinear().range([timeHeight - tm.bottom, tm.top]);
  const rangeLabel = timeSvg.append("text").attr("x", tm.left).attr("y", 14).attr("font-weight", "bold").attr("font-size", 13);
  const peakLabel = timeSvg.append("text").attr("x", width - tm.right).attr("y", 14).attr("text-anchor", "end").attr("fill", "#666");
  const yAxisGroup = timeSvg.append("g").attr("transform", `translate(${tm.left},0)`);
  timeSvg.append("g")
    .attr("transform", `translate(0,${timeHeight - tm.bottom})`)
    .call(d3.axisBottom(tx).tickValues(d3.range(startYear, endYear + 1, 5)).tickFormat(d3.format("d")));
  const areaPath = timeSvg.append("path").attr("fill", originColor).attr("fill-opacity", 0.25);
  const linePath = timeSvg.append("path").attr("fill", "none").attr("stroke", originColor).attr("stroke-width", 1.5);

  const brush = d3.brushX()
    .extent([[tm.left, tm.top - 4], [width - tm.right, timeHeight - tm.bottom]])
    .on("brush", brushed)
    .on("end", brushEnded);
  const brushGroup = timeSvg.append("g").call(brush);

  const tooltip = root.append("div")
    .style("position", "absolute")
    .style("pointer-events", "none")
    .style("background", "white")
    .style("border", "1px solid #bbb")
    .style("padding", "6px 8px")
    .style("border-radius", "3px")
    .style("box-shadow", "0 1px 3px rgba(0,0,0,0.15)")
    .style("display", "none");

  root.append("p")
    .style("color", "#666")
    .style("font-size", "11px")
    .style("max-width", "900px")
    .style("margin", "8px 0 0")
    .text("Counts are refugees plus other people in need of international protection, recorded by UNHCR at the end of each year (asylum seekers optional). People are counted again every year they remain displaced, so a range shows the average or peak number hosted, not a sum. Gray countries hosted no recorded refugees from the selected origin. A few small territories are not drawn on the map but still appear in the ranking. Origins that never reached 1,000 refugees are left out of the menu. Source: UNHCR Refugee Data Finder, CC BY 4.0.");

  function yearsFromSelection([x0, x1]) {
    let y0 = Math.max(startYear, Math.ceil(tx.invert(x0)));
    let y1 = Math.min(endYear, Math.floor(tx.invert(x1)));
    if (y0 > y1) y0 = y1 = Math.max(startYear, Math.min(endYear, Math.round(tx.invert((x0 + x1) / 2))));
    return [y0, y1];
  }

  function brushed(event) {
    if (!event.selection || !event.sourceEvent) return;
    state.range = yearsFromSelection(event.selection);
    update();
  }

  function brushEnded(event) {
    if (!event.sourceEvent) return;
    if (!event.selection) {
      state.range = [startYear, endYear];
      update();
      return;
    }
    state.range = yearsFromSelection(event.selection);
    brushGroup.transition().duration(150).call(brush.move, [tx(state.range[0] - 0.5), tx(state.range[1] + 0.5)]);
    update();
  }

  function drawTimeline() {
    timeline = series(state.origin, state.asylum);
    ty.domain([0, d3.max(timeline, d => d.value) || 1]).nice();
    yAxisGroup.call(d3.axisLeft(ty).ticks(4).tickFormat(fmt))
      .call(g => g.selectAll(".tick line").attr("x2", width - tm.left - tm.right).attr("stroke-opacity", 0.1));
    areaPath.datum(timeline).attr("d", d3.area().x(d => tx(d.year)).y0(ty(0)).y1(d => ty(d.value)));
    linePath.datum(timeline).attr("d", d3.line().x(d => tx(d.year)).y(d => ty(d.value)));
    const peak = d3.greatest(timeline, d => d.value);
    peakLabel.text(`${shortName(state.origin)}: peak of ${fmt(peak.value)} displaced abroad in ${peak.year}`);
  }

  function computeValues() {
    const [y0, y1] = state.range;
    const rows = byOrigin.get(state.origin).filter(r => r.year >= y0 && r.year <= y1);
    const perHost = d3.rollup(rows, v => d3.sum(v, r => r.refugees + (state.asylum ? r.asylum_seekers : 0)), r => r.host, r => r.year);
    const years = y1 - y0 + 1;
    current = new Map(Array.from(perHost, ([host, byYear]) => [
      host,
      state.measure === "mean" ? d3.sum(byYear.values()) / years : d3.max(byYear.values())
    ]).filter(([, v]) => v > 0));
  }

  function fillFor(iso) {
    if (iso === state.origin) return originColor;
    const v = current.get(iso);
    return v ? color(v) : noneColor;
  }

  function rangeText() {
    const [y0, y1] = state.range;
    return y0 === y1 ? `${y0}` : `${y0}–${y1}`;
  }

  function update() {
    computeValues();
    const measureText = state.measure === "mean" ? "average number hosted per year" : "number hosted in the peak year";
    rangeLabel.text(`Years selected: ${rangeText()}  (drag to change, click empty space to select all years)`);
    countryPaths.attr("fill", d => fillFor(d.properties.iso));
    legendNote.text(`Refugees from ${shortName(state.origin)}, ${measureText}, ${rangeText()}`);

    const total = d3.sum(current.values());
    const top = Array.from(current, ([host, value]) => ({host, value}))
      .sort((a, b) => d3.descending(a.value, b.value))
      .slice(0, 10);
    barTitle.text(`Top host countries, ${rangeText()}`);
    barSubtitle.text(state.measure === "mean" ? "Average refugees hosted per year" : "Refugees hosted in peak year");
    bx.domain([0, d3.max(top, d => d.value) || 1]);
    by.domain(top.map(d => d.host));

    barGroup.selectAll("g")
      .data(top, d => d.host)
      .join(enter => {
        const g = enter.append("g");
        g.append("rect");
        g.append("text").attr("class", "name").attr("text-anchor", "end").attr("dy", "0.35em");
        g.append("text").attr("class", "value").attr("dy", "0.35em");
        return g;
      })
      .attr("transform", d => `translate(0,${by(d.host)})`)
      .style("cursor", "default")
      .on("pointerenter", (event, d) => { state.hover = d.host; highlight(); })
      .on("pointermove", (event, d) => showTip(event, d.host))
      .on("pointerleave", () => { state.hover = null; highlight(); hideTip(); })
      .call(g => g.select("rect")
        .attr("x", bx(0))
        .attr("height", by.bandwidth())
        .attr("width", d => bx(d.value) - bx(0))
        .attr("fill", d => color(d.value)))
      .call(g => g.select(".name")
        .attr("x", bx(0) - 6)
        .attr("y", by.bandwidth() / 2)
        .text(d => {
          const n = shortName(d.host);
          return n.length > 18 ? `${n.slice(0, 17)}…` : n;
        }))
      .call(g => g.select(".value")
        .attr("y", by.bandwidth() / 2)
        .text(d => state.measure === "mean" ? `${fmt(d.value)} (${d.value / total < 0.005 ? "<1%" : d3.format(".0%")(d.value / total)})` : fmt(d.value))
        .each(function(d) {
          const inside = bx(d.value) - bx(0) > this.textContent.length * 6.6 + 10;
          d3.select(this)
            .attr("x", inside ? bx(d.value) - 4 : bx(d.value) + 4)
            .attr("text-anchor", inside ? "end" : "start")
            .attr("fill", inside && d.value >= 100000 ? "white" : "black");
        }));

    if (!top.length) {
      barSubtitle.text("No refugees recorded from this origin in these years");
    }
    highlight();
  }

  function highlight() {
    countryPaths
      .attr("stroke", d => d.properties.iso && d.properties.iso === state.hover ? "black" : "white")
      .attr("stroke-width", d => d.properties.iso && d.properties.iso === state.hover ? 1.5 : 0.4)
      .filter(d => d.properties.iso && d.properties.iso === state.hover)
      .raise();
    barGroup.selectAll("g").attr("opacity", d => state.hover && d.host !== state.hover ? 0.45 : 1);
  }

  function showTip(event, iso, fallbackName) {
    const name = iso ? (nameOf.get(iso) || iso) : fallbackName;
    let html = `<strong>${name}</strong><br>`;
    if (iso === state.origin) {
      const end = timeline.find(d => d.year === state.range[1]).value;
      html += `Origin country<br>${d3.format(",.0f")(end)} displaced abroad at the end of ${state.range[1]}`;
    } else if (current.has(iso)) {
      const v = current.get(iso);
      html += state.measure === "mean"
        ? `Average per year, ${rangeText()}: ${d3.format(",.0f")(v)}<br>${d3.format(".1%")(v / d3.sum(current.values()))} of refugees from ${shortName(state.origin)}`
        : `Peak year, ${rangeText()}: ${d3.format(",.0f")(v)}`;
    } else {
      html += `No recorded refugees from ${shortName(state.origin)}, ${rangeText()}`;
    }
    if (originSet.has(iso) && iso !== state.origin) html += `<br><span style="color:#666">Click to view refugees from ${name}</span>`;
    const [x, y] = d3.pointer(event, root.node());
    tooltip.style("display", null).html(html)
      .style("left", `${Math.min(x + 14, width - 240)}px`)
      .style("top", `${y + 14}px`);
  }

  function hideTip() {
    tooltip.style("display", "none");
  }

  function setOrigin(iso) {
    state.origin = iso;
    select.property("value", iso);
    drawTimeline();
    hideTip();
    update();
  }

  setOrigin(state.origin);
  const firstPeak = d3.greatest(timeline, d => d.value).year;
  state.range = options.range || [Math.max(startYear, firstPeak - 4), firstPeak];
  brushGroup.call(brush.move, [tx(state.range[0] - 0.5), tx(state.range[1] + 0.5)]);
  update();
  return root.node();
}

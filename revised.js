export function revisedExplorer(flows, countries, world, population) {
  const width = 960;
  const mapWidth = 620;
  const mapHeight = 330;
  const barWidth = 320;
  const barHeight = 380;
  const timeHeight = 150;
  const smallHeight = 120;
  const startYear = 1980;
  const endYear = 2025;

  const nameOf = new Map(countries.map(d => [d.iso, d.name]));
  const shortOf = new Map(countries.map(d => [d.iso, d.short]));
  const label = iso => {
    if (iso === "UNK") return "Origin not recorded";
    if (iso === "XXA") return "Stateless";
    return shortOf.get(iso) || iso;
  };
  const isUnknown = iso => iso === "UNK" || iso === "XXA";
  const fmt = v => v >= 1000 ? d3.format(".3~s")(v).replace("G", "B") : d3.format(",.0f")(v);
  const fmtRate = v => v >= 10 ? d3.format(",.0f")(v) : d3.format(".1f")(v);

  const popOf = d3.rollup(population, v => v[0].pop, d => d.iso, d => d.year);
  const hostRows = flows.filter(d => d.host !== "UNK");
  const byHost = d3.group(hostRows, d => d.host);
  const byOrigin = d3.group(flows, d => d.origin);
  const hostSet = new Set(Array.from(byHost, ([iso, rows]) => [iso, d3.sum(rows, r => r.refugees)]).filter(d => d[1] > 0).map(d => d[0]));
  const originSet = new Set(Array.from(byOrigin, ([iso, rows]) => [iso, d3.sum(rows, r => r.refugees)]).filter(d => d[1] > 0 && !isUnknown(d[0])).map(d => d[0]));
  const searchable = Array.from(new Set([...hostSet, ...originSet]))
    .filter(iso => nameOf.has(iso))
    .sort((a, b) => d3.ascending(label(a), label(b)));

  const state = {mode: "all", side: "hosts", country: null, range: [endYear, endYear], perCapita: false, asylum: false, hover: null};
  let items = [];
  let itemByIso = new Map();

  const countColor = d3.scaleThreshold()
    .domain([1000, 10000, 50000, 100000, 500000, 1000000])
    .range(d3.schemeOrRd[7]);
  const rateColor = d3.scaleThreshold()
    .domain([1, 5, 20, 50, 100, 200])
    .range(d3.schemePurples[7]);
  const originColor = d3.scaleThreshold()
    .domain(countColor.domain())
    .range(d3.schemeBlues[7]);
  const noneColor = "url(#no-data)";
  const selectedColor = "#4a4a4a";
  const unknownColor = "#9a9a9a";

  const amount = r => r.refugees + (state.asylum ? r.asylum_seekers : 0);
  const usesRate = () => state.perCapita && state.mode !== "into";
  const valueOf = d => usesRate() ? d.rate : d.count;
  const showsOrigins = () => state.mode === "into" || (state.mode === "all" && state.side === "origins");
  const colorOf = d => {
    if (isUnknown(d.iso)) return unknownColor;
    if (usesRate()) return rateColor(d.rate);
    return showsOrigins() ? originColor(d.count) : countColor(d.count);
  };

  const root = d3.create("div")
    .style("font", "12px sans-serif")
    .style("max-width", `${width}px`)
    .style("position", "relative");
  root.append("style").text(`
    .rx-focus:focus { outline: none; }
    .rx-focus:focus-visible > rect:first-of-type { stroke: black; stroke-width: 2px; }
    .rx-time:focus-visible { outline: 2px solid black; }
  `);
  const status = root.append("p")
    .attr("aria-live", "polite")
    .style("position", "absolute")
    .style("width", "1px")
    .style("height", "1px")
    .style("overflow", "hidden")
    .style("clip", "rect(0 0 0 0)");

  const title = root.append("h2")
    .style("margin", "0 0 4px")
    .style("font", "bold 20px sans-serif");
  const intro = root.append("p")
    .style("margin", "0 0 10px")
    .style("color", "#555")
    .style("max-width", "780px");

  const controls = root.append("div")
    .style("display", "flex")
    .style("flex-wrap", "wrap")
    .style("gap", "18px")
    .style("align-items", "center")
    .style("margin-bottom", "6px");

  const search = controls.append("label").text("Find a country ");
  const searchInput = search.append("input")
    .attr("list", "country-list")
    .attr("placeholder", "Type a name")
    .style("width", "150px")
    .on("change", event => {
      const text = event.target.value.trim().toLowerCase();
      const iso = searchable.find(c => label(c).toLowerCase() === text || (nameOf.get(c) || "").toLowerCase() === text);
      if (!iso) return;
      const mode = state.mode === "from" || (state.mode === "all" && state.side === "origins") ? "from" : "into";
      if (mode === "into" && !hostSet.has(iso)) setCountry("from", iso);
      else if (mode === "from" && !originSet.has(iso)) setCountry("into", iso);
      else setCountry(mode, iso);
    });
  search.append("datalist")
    .attr("id", "country-list")
    .selectAll("option")
    .data(searchable)
    .join("option")
    .attr("value", d => label(d));

  const measureGroup = controls.append("span");
  measureGroup.append("span").text("Show ");
  const measureInputs = [];
  for (const [value, text] of [[false, "total refugees"], [true, "per 1,000 residents"]]) {
    const option = measureGroup.append("label").style("margin-right", "8px");
    const input = option.append("input")
      .attr("type", "radio")
      .attr("name", "measure")
      .property("checked", value === state.perCapita)
      .on("change", () => { state.perCapita = value; drawTimeline(); update(); });
    option.append("span").text(` ${text}`);
    measureInputs.push(input);
  }
  const measureNote = measureGroup.append("span").style("color", "#888");

  const asylumLabel = controls.append("label");
  const asylumInput = asylumLabel.append("input")
    .attr("type", "checkbox")
    .on("change", event => {
      state.asylum = event.target.checked;
      drawTimeline();
      update();
    });
  asylumLabel.append("span").text(" Include asylum seekers");

  const views = [
    {text: "Syrians in 2015: heaviest load", mode: "from", country: "SYR", range: [2015, 2015], perCapita: true},
    {text: "Who lives in Uganda", mode: "into", country: "UGA", range: [2016, 2020]},
    {text: "Venezuelans since 2018", mode: "from", country: "VEN", range: [2018, endYear]},
    {text: "Ukraine since 2022", mode: "from", country: "UKR", range: [2022, endYear]},
    {text: "Afghans, 1980–2025", mode: "from", country: "AFG", range: [startYear, endYear]},
    {text: "Largest share fled, 2025", mode: "all", side: "origins", range: [endYear, endYear], perCapita: true}
  ];
  const viewBar = root.append("div")
    .style("display", "flex")
    .style("flex-wrap", "wrap")
    .style("gap", "6px")
    .style("align-items", "center")
    .style("margin-bottom", "8px");
  viewBar.append("span").text("Start with:").style("color", "#555");
  viewBar.selectAll("button")
    .data(views)
    .join("button")
    .text(d => d.text)
    .style("padding", "3px 8px")
    .style("font-size", "11px")
    .style("border", "1px solid #bbb")
    .style("border-radius", "12px")
    .style("background", "#f7f7f7")
    .on("click", (event, d) => applyView(d));

  const flipBar = root.append("div")
    .style("display", "flex")
    .style("flex-wrap", "wrap")
    .style("gap", "8px")
    .style("align-items", "center")
    .style("margin-bottom", "8px")
    .style("min-height", "28px");
  const sideButtons = [["hosts", "Where refugees are living"], ["origins", "Where refugees come from"]].map(([side, text]) => flipBar.append("button")
    .text(text)
    .style("padding", "4px 10px")
    .style("border", "1px solid #999")
    .style("border-radius", "3px")
    .on("click", () => {
      state.side = side;
      update();
    }));
  const flipButtons = ["into", "from"].map(mode => flipBar.append("button")
    .style("padding", "4px 10px")
    .style("border", "1px solid #999")
    .style("border-radius", "3px")
    .on("click", () => {
      if (mode === "into" && !hostSet.has(state.country)) return;
      if (mode === "from" && !originSet.has(state.country)) return;
      setCountry(mode, state.country);
    }));
  const backButton = flipBar.append("button")
    .text("Back to all countries")
    .style("padding", "4px 10px")
    .on("click", () => setCountry("all", null));

  const row = root.append("div")
    .style("display", "flex")
    .style("flex-wrap", "wrap")
    .style("gap", "20px");

  const mapBox = row.append("div").style("position", "relative");
  const mapSvg = mapBox.append("svg")
    .attr("width", mapWidth)
    .attr("height", mapHeight + 46)
    .attr("viewBox", [0, 0, mapWidth, mapHeight + 46])
    .style("max-width", "100%")
    .style("height", "auto");
  const zoomButtons = mapBox.append("div")
    .style("position", "absolute")
    .style("left", "8px")
    .style("top", "8px")
    .style("display", "flex")
    .style("flex-direction", "column")
    .style("gap", "2px");

  const projection = d3.geoEqualEarth().fitExtent([[4, 4], [mapWidth - 4, mapHeight - 4]], {type: "Sphere"});
  const path = d3.geoPath(projection);

  const pattern = mapSvg.append("defs").append("pattern")
    .attr("id", "no-data")
    .attr("width", 5)
    .attr("height", 5)
    .attr("patternUnits", "userSpaceOnUse")
    .attr("patternTransform", "rotate(45)");
  pattern.append("rect").attr("width", 5).attr("height", 5).attr("fill", "#ececec");
  pattern.append("line").attr("x1", 0).attr("y1", 0).attr("x2", 0).attr("y2", 5).attr("stroke", "#c8c8c8").attr("stroke-width", 1.2);
  const keyPattern = mapSvg.select("defs").append("pattern")
    .attr("id", "no-data-key")
    .attr("width", 5)
    .attr("height", 5)
    .attr("patternUnits", "userSpaceOnUse")
    .attr("patternTransform", "rotate(45)");
  keyPattern.append("rect").attr("width", 5).attr("height", 5).attr("fill", "#ececec");
  keyPattern.append("line").attr("y2", 5).attr("stroke", "#c8c8c8").attr("stroke-width", 1.2);
  mapSvg.attr("role", "img");

  mapSvg.append("clipPath")
    .attr("id", "map-clip")
    .append("rect")
    .attr("width", mapWidth)
    .attr("height", mapHeight);
  const mapLayer = mapSvg.append("g").attr("clip-path", "url(#map-clip)").append("g");
  mapLayer.append("path")
    .attr("d", path({type: "Sphere"}))
    .attr("fill", "#f3f6f8")
    .attr("stroke", "#ccc")
    .attr("vector-effect", "non-scaling-stroke");
  mapLayer.append("path")
    .attr("d", path(d3.geoGraticule10()))
    .attr("fill", "none")
    .attr("stroke", "#e4e9ec")
    .attr("vector-effect", "non-scaling-stroke");

  const countryPaths = mapLayer.append("g")
    .selectAll("path")
    .data(world.features)
    .join("path")
    .attr("d", path)
    .attr("fill", noneColor)
    .attr("stroke", "#777")
    .attr("stroke-width", 0.5)
    .attr("vector-effect", "non-scaling-stroke")
    .on("click", (event, d) => follow(d.properties.iso))
    .on("pointerenter", (event, d) => { state.hover = d.properties.iso; highlight(); })
    .on("pointermove", (event, d) => showTip(event, d.properties.iso, d.properties.name))
    .on("pointerleave", () => { state.hover = null; highlight(); hideTip(); });

  const zoom = d3.zoom()
    .scaleExtent([1, 12])
    .translateExtent([[0, 0], [mapWidth, mapHeight]])
    .extent([[0, 0], [mapWidth, mapHeight]])
    .filter(event => event.type !== "wheel" || event.ctrlKey)
    .on("zoom", event => {
      mapLayer.attr("transform", event.transform);
      pattern.attr("patternTransform", `rotate(45) scale(${1 / event.transform.k})`);
    });
  mapSvg.call(zoom).on("dblclick.zoom", null);
  for (const [text, name, action] of [["+", "Zoom in", () => mapSvg.transition().duration(300).call(zoom.scaleBy, 1.8)], ["−", "Zoom out", () => mapSvg.transition().duration(300).call(zoom.scaleBy, 1 / 1.8)], ["Reset", "Reset zoom", () => mapSvg.transition().duration(500).call(zoom.transform, d3.zoomIdentity)]]) {
    zoomButtons.append("button")
      .text(text)
      .attr("aria-label", name)
      .style("min-width", "28px")
      .style("font-size", "11px")
      .on("click", action);
  }

  const legend = mapSvg.append("g").attr("transform", `translate(10,${mapHeight + 12})`);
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
  const barMargin = {top: 44, right: 12, left: 136};
  const bx = d3.scaleLinear().range([barMargin.left, barWidth - barMargin.right]);
  const by = d3.scaleBand().range([barMargin.top, barHeight - 6]).padding(0.18);
  const barGroup = barSvg.append("g");

  const timeWidth = width - 90;
  const timeRow = root.append("div")
    .style("display", "flex")
    .style("align-items", "center")
    .style("gap", "10px")
    .style("margin-top", "6px");
  const timeSvg = timeRow.append("svg")
    .attr("class", "rx-time")
    .attr("tabindex", 0)
    .attr("role", "group")
    .on("keydown", event => {
      const step = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
      if (!step) return;
      event.preventDefault();
      const [y0, y1] = state.range;
      if (y0 + step < startYear || y1 + step > endYear) return;
      setRange([y0 + step, y1 + step]);
    })
    .attr("width", timeWidth)
    .attr("height", timeHeight)
    .attr("viewBox", [0, 0, timeWidth, timeHeight])
    .style("max-width", "100%")
    .style("height", "auto");
  timeRow.append("button")
    .text("All years")
    .on("click", () => setRange([startYear, endYear]));

  const tm = {top: 30, right: 20, bottom: 24, left: 52};
  const tx = d3.scaleLinear().domain([startYear - 0.5, endYear + 0.5]).range([tm.left, timeWidth - tm.right]);
  const ty = d3.scaleLinear().range([timeHeight - tm.bottom, tm.top]);
  const rangeLabel = timeSvg.append("text").attr("x", tm.left).attr("y", 14).attr("font-weight", "bold").attr("font-size", 13);
  const peakLabel = timeSvg.append("text").attr("x", timeWidth - tm.right).attr("y", 14).attr("text-anchor", "end").attr("fill", "#666");
  const yAxisGroup = timeSvg.append("g").attr("transform", `translate(${tm.left},0)`);
  timeSvg.append("g")
    .attr("transform", `translate(0,${timeHeight - tm.bottom})`)
    .call(d3.axisBottom(tx).tickValues(d3.range(startYear, endYear + 1, 5)).tickFormat(d3.format("d")));
  const areaPath = timeSvg.append("path").attr("fill", "#888").attr("fill-opacity", 0.25);
  const linePath = timeSvg.append("path").attr("fill", "none").attr("stroke", "#555").attr("stroke-width", 1.5);

  const brush = d3.brushX()
    .extent([[tm.left, tm.top - 4], [timeWidth - tm.right, timeHeight - tm.bottom]])
    .on("brush", brushed)
    .on("end", brushEnded);
  const brushGroup = timeSvg.append("g").call(brush);

  const smallTitle = root.append("div")
    .style("font-weight", "bold")
    .style("font-size", "13px")
    .style("margin", "10px 0 2px");
  const smallSvg = root.append("svg")
    .attr("role", "group")
    .attr("width", width)
    .attr("height", smallHeight)
    .attr("viewBox", [0, 0, width, smallHeight])
    .style("max-width", "100%")
    .style("height", "auto");
  const smallCount = 5;
  const smallGap = 16;
  const smallWidth = (width - smallGap * (smallCount - 1)) / smallCount;
  const sx = d3.scaleLinear().domain([startYear, endYear]).range([4, smallWidth - 4]);
  const sy = d3.scaleLinear().range([smallHeight - 18, 34]);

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
    .text("Counts are refugees plus other people in need of international protection, recorded by UNHCR at the end of each year (asylum seekers optional). People are counted again every year they remain displaced, so a range of years shows the average number hosted per year, not a sum. Per 1,000 residents divides that average by the average population, over the same years, of the country being shaded: the host when showing where refugees live, the country they fled when showing where they come from. UNHCR records which country people fled and where they live now, not the routes they took, so the explorer cannot show people moving on from one host to another. Zoom with the buttons or ctrl and scroll, and drag to pan. Sources: UNHCR Refugee Data Finder, CC BY 4.0; World Bank, Population, total (SP.POP.TOTL).");

  function yearsFromSelection([x0, x1]) {
    let y0 = Math.max(startYear, Math.ceil(tx.invert(x0)));
    let y1 = Math.min(endYear, Math.floor(tx.invert(x1)));
    if (y0 > y1) y0 = y1 = Math.max(startYear, Math.min(endYear, Math.round(tx.invert((x0 + x1) / 2))));
    return [y0, y1];
  }

  function setRange(range) {
    state.range = range;
    brushGroup.call(brush.move, [tx(range[0] - 0.5), tx(range[1] + 0.5)]);
    update();
    if (state.mode !== "all") zoomToSelection();
  }

  function brushed(event) {
    if (!event.selection || !event.sourceEvent) return;
    state.range = yearsFromSelection(event.selection);
    update();
  }

  function brushEnded(event) {
    if (!event.sourceEvent) return;
    if (!event.selection) {
      const [x] = d3.pointer(event.sourceEvent, timeSvg.node());
      const year = Math.max(startYear, Math.min(endYear, Math.round(tx.invert(x))));
      setRange([year, year]);
      return;
    }
    state.range = yearsFromSelection(event.selection);
    brushGroup.transition().duration(150).call(brush.move, [tx(state.range[0] - 0.5), tx(state.range[1] + 0.5)]);
    update();
    if (state.mode !== "all") zoomToSelection();
  }

  function rowsForView() {
    if (state.mode === "into") return byHost.get(state.country) || [];
    if (state.mode === "from") return byOrigin.get(state.country) || [];
    return hostRows;
  }

  function keyOf(r) {
    return showsOrigins() ? r.origin : r.host;
  }

  function averagePop(iso, y0, y1) {
    const pops = d3.range(y0, y1 + 1).map(y => popOf.get(iso)?.get(y)).filter(p => p > 0);
    return pops.length ? d3.mean(pops) : null;
  }

  function computeValues() {
    const [y0, y1] = state.range;
    const years = y1 - y0 + 1;
    const rows = rowsForView().filter(r => r.year >= y0 && r.year <= y1);
    const sums = d3.rollup(rows, v => d3.sum(v, amount), keyOf);
    items = [];
    for (const [iso, sum] of sums) {
      if (sum <= 0 || (state.mode === "from" && iso === "UNK")) continue;
      const count = sum / years;
      const pop = state.mode === "into" || isUnknown(iso) ? null : averagePop(iso, y0, y1);
      items.push({iso, count, pop, rate: pop ? count / pop * 1000 : null});
    }
    itemByIso = new Map(items.map(d => [d.iso, d]));
  }

  function selectedShare() {
    const [y0, y1] = state.range;
    const total = d3.sum(items, d => d.count);
    const pop = averagePop(state.country, y0, y1);
    return pop && total ? total / pop * 1000 : null;
  }

  function seriesFor(filterRow, rateIso) {
    const totals = d3.rollup(rowsForView().filter(filterRow), v => d3.sum(v, amount), r => r.year);
    return d3.range(startYear, endYear + 1).map(year => {
      const count = totals.get(year) || 0;
      if (!rateIso) return {year, value: count};
      const pop = popOf.get(rateIso)?.get(year);
      return {year, value: pop ? count / pop * 1000 : null};
    });
  }

  function averageText(value) {
    return state.range[0] === state.range[1] ? fmt(value) : `an average of ${fmt(value)}`;
  }

  function rangeText() {
    const [y0, y1] = state.range;
    return y0 === y1 ? `${y0}` : `${y0}–${y1}`;
  }

  function drawTimeline() {
    const timeline = seriesFor(() => true, null);
    ty.domain([0, d3.max(timeline, d => d.value) || 1]).nice();
    yAxisGroup.call(d3.axisLeft(ty).ticks(4).tickFormat(fmt))
      .call(g => g.selectAll(".tick line").attr("x2", timeWidth - tm.left - tm.right).attr("stroke-opacity", 0.1));
    areaPath.datum(timeline).attr("d", d3.area().x(d => tx(d.year)).y0(ty(0)).y1(d => ty(d.value)));
    linePath.datum(timeline).attr("d", d3.line().x(d => tx(d.year)).y(d => ty(d.value)));
    const peak = d3.greatest(timeline, d => d.value);
    const what = state.mode === "into" ? `Refugees living in ${label(state.country)}`
      : state.mode === "from" ? `Refugees from ${label(state.country)}`
      : "Refugees hosted worldwide";
    peakLabel.text(peak.value > 0 ? `${what}: peak of ${fmt(peak.value)} in ${peak.year}` : `${what}: none recorded`);
  }

  function drawText() {
    const name = state.country ? label(state.country) : "";
    const share = state.mode === "all" ? null : selectedShare();
    const total = d3.sum(items, d => d.count);
    if (state.mode === "all" && state.side === "hosts") {
      title.text("Which countries host the world's refugees?");
      intro.text("The map and the ranking show how many refugees each country was hosting. Switch to per 1,000 residents to see how heavy that load was for the country's own population. Click a country to see who is living there, and drag across the timeline or click a year to change the years shown.");
    } else if (state.mode === "all") {
      title.text("Where do the world's refugees come from?");
      intro.text("The map and the ranking show how many refugees from each country were living abroad. Switch to per 1,000 residents to see what share of the country's own population that was. Click a country to see where its refugees went.");
    } else if (state.mode === "into") {
      title.text(`Who are the refugees living in ${name}?`);
      intro.text(`Countries are shaded by how many of their people were living in ${name} as refugees. Click one of them to see everywhere its refugees went.`
        + (share ? ` In ${rangeText()}, ${name} hosted ${averageText(total)} refugees, about ${fmtRate(share)} for every 1,000 people living there.` : ""));
    } else {
      title.text(`Where did refugees from ${name} go?`);
      intro.text(`Countries are shaded by how many refugees from ${name} they hosted. Click one of them to see everyone living there.`
        + (share ? ` In ${rangeText()}, ${averageText(total)} refugees from ${name} were living abroad, about ${fmtRate(share)} for every 1,000 people living in ${name}.` : ""));
    }
    sideButtons.forEach((button, i) => {
      const on = (i === 0) === (state.side === "hosts");
      button.style("display", state.mode === "all" ? null : "none")
        .attr("aria-pressed", on)
        .style("background", on ? "#333" : "white")
        .style("color", on ? "white" : "black");
    });
    flipButtons.forEach(button => button.style("display", state.mode === "all" ? "none" : null));
    backButton.style("display", state.mode === "all" ? "none" : null);
    flipButtons[0].text(`Refugees living in ${name}`)
      .property("disabled", !hostSet.has(state.country))
      .attr("aria-pressed", state.mode === "into")
      .style("background", state.mode === "into" ? "#333" : "white")
      .style("color", state.mode === "into" ? "white" : "black");
    flipButtons[1].text(`Refugees from ${name}`)
      .property("disabled", !originSet.has(state.country))
      .attr("aria-pressed", state.mode === "from")
      .style("background", state.mode === "from" ? "#333" : "white")
      .style("color", state.mode === "from" ? "white" : "black");
    const rateOff = state.mode === "into";
    measureInputs.forEach(input => input.property("disabled", rateOff));
    measureNote.text(rateOff ? "(compares host countries, so it is off here)" : "");
    rangeLabel.text(`Years selected: ${rangeText()}  (drag to change, click a year to pick just that year)`);
  }

  function drawLegend() {
    const rate = usesRate();
    const scale = rate ? rateColor : showsOrigins() ? originColor : countColor;
    const labelFor = i => {
      if (i === 0) return rate ? "<1" : "<1K";
      const v = scale.domain()[i - 1];
      return rate ? `${v}+` : `${fmt(v)}+`;
    };
    const entries = [];
    if (state.mode !== "all") entries.push({fill: selectedColor, label: label(state.country)});
    entries.push({fill: "url(#no-data-key)", label: "None"});
    scale.range().forEach((c, i) => entries.push({fill: c, label: labelFor(i)}));
    let x = 0;
    for (const e of entries) {
      e.text = e.label.length > 14 ? `${e.label.slice(0, 13)}…` : e.label;
      e.x = x;
      x += 26 + e.text.length * 6.2;
    }
    legend.selectAll("g")
      .data(entries)
      .join(enter => {
        const g = enter.append("g");
        g.append("rect").attr("width", 14).attr("height", 12).attr("stroke", "#bbb").attr("stroke-width", 0.5);
        g.append("text").attr("x", 18).attr("y", 10);
        return g;
      })
      .attr("transform", d => `translate(${d.x},0)`)
      .call(g => g.select("rect").attr("fill", d => d.fill))
      .call(g => g.select("text").text(d => d.text));
    const unit = rate ? "refugees per 1,000 residents of each host" : "refugees, average per year";
    legendNote.text(state.mode === "into"
      ? `Where the refugees living in ${label(state.country)} came from, average per year, ${rangeText()}`
      : state.mode === "from"
        ? `Where refugees from ${label(state.country)} were living, ${unit}, ${rangeText()}`
        : state.side === "origins"
          ? `Refugees from each country living abroad, ${rate ? "per 1,000 residents of the country they fled" : "average per year"}, ${rangeText()}`
          : `Refugees hosted by each country, ${rate ? "per 1,000 residents" : "average per year"}, ${rangeText()}`);
  }

  function drawMap() {
    countryPaths.attr("fill", f => {
      const iso = f.properties.iso;
      if (state.mode !== "all" && iso === state.country) return selectedColor;
      const d = itemByIso.get(iso);
      if (!d || (usesRate() && d.rate === null)) return noneColor;
      return colorOf(d);
    })
      .style("cursor", f => canFollow(f.properties.iso) ? "pointer" : null);
  }

  function drawBars() {
    const top = items
      .filter(d => valueOf(d) !== null)
      .sort((a, b) => valueOf(b) - valueOf(a))
      .slice(0, 10);
    const total = d3.sum(items, d => d.count);
    barTitle.text(state.mode === "into" ? `Where they came from, ${rangeText()}`
      : showsOrigins() ? `Top countries of origin, ${rangeText()}`
      : `Top host countries, ${rangeText()}`);
    barSubtitle.text(!top.length ? "No refugees recorded in these years"
      : usesRate() ? (showsOrigins() ? "Per 1,000 residents of the country they fled" : "Refugees per 1,000 residents, average per year")
      : "Refugees, average per year (share of total)");
    bx.domain([0, d3.max(top, valueOf) || 1]);
    by.domain(top.map(d => d.iso))
      .range([barMargin.top, Math.min(barHeight - 6, barMargin.top + Math.max(top.length, 1) * 33)]);

    barGroup.selectAll("g")
      .data(top, d => d.iso)
      .join(enter => {
        const g = enter.append("g");
        g.append("rect");
        g.append("text").attr("class", "name").attr("text-anchor", "end").attr("dy", "0.35em");
        g.append("text").attr("class", "value").attr("dy", "0.35em");
        return g;
      })
      .attr("transform", d => `translate(0,${by(d.iso)})`)
      .style("cursor", d => canFollow(d.iso) ? "pointer" : "default")
      .call(keyboard, d => `${label(d.iso)}: ${valueText(d, total)}`)
      .on("click", (event, d) => follow(d.iso))
      .on("pointerenter", (event, d) => { state.hover = d.iso; highlight(); })
      .on("pointermove", (event, d) => showTip(event, d.iso))
      .on("pointerleave", () => { state.hover = null; highlight(); hideTip(); })
      .call(g => g.select("rect")
        .attr("x", bx(0))
        .attr("height", by.bandwidth())
        .attr("width", d => bx(valueOf(d)) - bx(0))
        .attr("fill", colorOf))
      .call(g => g.select(".name")
        .attr("x", bx(0) - 6)
        .attr("y", by.bandwidth() / 2)
        .text(d => {
          const n = label(d.iso);
          return n.length > 20 ? `${n.slice(0, 19)}…` : n;
        }))
      .call(g => g.select(".value")
        .attr("y", by.bandwidth() / 2)
        .text(d => valueText(d, total))
        .each(function(d) {
          const inside = bx(valueOf(d)) - bx(0) > this.textContent.length * 6.6 + 10;
          d3.select(this)
            .attr("x", inside ? bx(valueOf(d)) - 4 : bx(valueOf(d)) + 4)
            .attr("text-anchor", inside ? "end" : "start")
            .attr("fill", inside && d3.lab(colorOf(d)).l < 60 ? "white" : "black");
        }));
  }

  function drawSmallMultiples() {
    const rate = usesRate();
    const top = items
      .filter(d => valueOf(d) !== null && !isUnknown(d.iso))
      .sort((a, b) => valueOf(b) - valueOf(a))
      .slice(0, smallCount);
    const panels = top.map(d => ({
      iso: d.iso,
      series: seriesFor(r => keyOf(r) === d.iso, rate ? d.iso : null)
    }));
    const what = state.mode === "into" ? `refugees from each country living in ${label(state.country)}`
      : state.mode === "from" ? `refugees from ${label(state.country)} in each host`
      : state.side === "origins" ? "refugees from each country living abroad"
      : "refugees hosted by each country";
    smallTitle.text(panels.length ? `How the top ${panels.length} changed over time: ${what}, ${rate ? "per 1,000 residents" : "per year"}, all on one scale` : "");
    sy.domain([0, d3.max(panels, p => d3.max(p.series, s => s.value)) || 1]).nice();
    const [y0, y1] = state.range;

    smallSvg.selectAll("g.panel")
      .data(panels, d => d.iso)
      .join(enter => {
        const g = enter.append("g").attr("class", "panel");
        g.append("rect").attr("class", "frame").attr("fill", "white").attr("stroke", "#ddd");
        g.append("rect").attr("class", "years").attr("fill", "#d6e4f0");
        g.append("path").attr("class", "line").attr("fill", "none").attr("stroke", "#333").attr("stroke-width", 1.3);
        g.append("text").attr("class", "name").attr("x", 6).attr("y", 14).attr("font-weight", "bold");
        g.append("text").attr("class", "peak").attr("x", 6).attr("y", 27).attr("fill", "#666");
        g.append("text").attr("y", smallHeight - 4).attr("fill", "#888").attr("x", sx(startYear)).text(startYear);
        g.append("text").attr("y", smallHeight - 4).attr("fill", "#888").attr("x", sx(endYear)).attr("text-anchor", "end").text(endYear);
        return g;
      })
      .attr("transform", (d, i) => `translate(${i * (smallWidth + smallGap)},0)`)
      .style("cursor", d => canFollow(d.iso) ? "pointer" : "default")
      .call(keyboard, d => {
        const peak = d3.greatest(d.series, s => s.value);
        return `${label(d.iso)} over time, peak ${rate ? fmtRate(peak.value) : fmt(peak.value)} in ${peak.year}`;
      })
      .on("click", (event, d) => follow(d.iso))
      .on("pointerenter", (event, d) => { state.hover = d.iso; highlight(); })
      .on("pointerleave", () => { state.hover = null; highlight(); })
      .call(g => g.select(".frame").attr("width", smallWidth).attr("height", smallHeight - 14))
      .call(g => g.select(".years")
        .attr("x", sx(Math.max(startYear, y0 - 0.5)))
        .attr("width", Math.max(2, sx(Math.min(endYear, y1 + 0.5)) - sx(Math.max(startYear, y0 - 0.5))))
        .attr("y", 34)
        .attr("height", smallHeight - 52))
      .call(g => g.select(".line").attr("d", d => d3.line()
        .defined(s => s.value !== null)
        .x(s => sx(s.year))
        .y(s => sy(s.value))(d.series)))
      .call(g => g.select(".name").text(d => label(d.iso)))
      .call(g => g.select(".peak").text(d => {
        const peak = d3.greatest(d.series, s => s.value);
        return `peak ${rate ? fmtRate(peak.value) : fmt(peak.value)} in ${peak.year}`;
      }));
  }

  function writeUrl() {
    const params = new URLSearchParams();
    if (state.mode !== "all") params.set("view", state.mode);
    if (state.country) params.set("country", state.country);
    if (state.mode === "all" && state.side === "origins") params.set("side", "origins");
    params.set("years", state.range[0] === state.range[1] ? `${state.range[0]}` : `${state.range[0]}-${state.range[1]}`);
    if (state.perCapita) params.set("measure", "rate");
    if (state.asylum) params.set("asylum", "1");
    history.replaceState(null, "", `?${params}`);
  }

  function readUrl() {
    const params = new URLSearchParams(location.search);
    const view = {mode: "all", side: params.get("side") === "origins" ? "origins" : "hosts", range: [endYear, endYear]};
    const country = (params.get("country") || "").toUpperCase();
    const mode = params.get("view");
    if (mode === "into" && hostSet.has(country)) Object.assign(view, {mode, country});
    if (mode === "from" && originSet.has(country)) Object.assign(view, {mode, country});
    const years = (params.get("years") || "").split("-").map(Number).filter(y => y >= startYear && y <= endYear);
    if (years.length) view.range = [Math.min(...years), Math.max(...years)];
    view.perCapita = params.get("measure") === "rate";
    view.asylum = params.get("asylum") === "1";
    return view;
  }

  function applyView(view) {
    state.mode = view.mode;
    state.side = view.side || "hosts";
    state.country = view.country || null;
    state.perCapita = !!view.perCapita;
    if (view.asylum !== undefined) state.asylum = view.asylum;
    measureInputs.forEach((input, i) => input.property("checked", (i === 1) === state.perCapita));
    asylumInput.property("checked", state.asylum);
    searchInput.property("value", state.country ? label(state.country) : "");
    hideTip();
    drawTimeline();
    setRange(view.range);
    if (state.mode === "all") zoomToSelection();
  }

  function valueText(d, total) {
    if (usesRate()) return fmtRate(d.rate);
    return `${fmt(d.count)} (${d.count / total < 0.005 ? "<1%" : d3.format(".0%")(d.count / total)})`;
  }

  function keyboard(selection, describe) {
    selection
      .classed("rx-focus", true)
      .attr("tabindex", 0)
      .attr("role", d => canFollow(d.iso) ? "button" : "img")
      .attr("aria-label", d => {
        if (!canFollow(d.iso)) return describe(d);
        const next = targetMode(d.iso) === "from" ? `see where refugees from ${label(d.iso)} went` : `see who is living in ${label(d.iso)}`;
        return `${describe(d)}. Press Enter to ${next}`;
      })
      .on("keydown", (event, d) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        follow(d.iso);
      })
      .on("focus", (event, d) => { state.hover = d.iso; highlight(); })
      .on("blur", () => { state.hover = null; highlight(); });
  }

  function describeView() {
    const top = barGroup.selectAll("g").data().slice(0, 3);
    const total = d3.sum(items, d => d.count);
    const list = top.map(d => `${label(d.iso)} ${valueText(d, total)}`).join(", ");
    mapSvg.attr("aria-label", `Map. ${legendNote.text()}. Use Find a country or the ranking to choose a country.`);
    timeSvg.attr("aria-label", `Timeline. Years selected: ${rangeText()}. Use the left and right arrow keys to move the selection one year.`);
    smallSvg.attr("aria-label", smallTitle.text());
    status.text(`${title.text()} ${barTitle.text()}. ${list ? `Top: ${list}.` : "No refugees recorded in these years."}`);
  }

  function update() {
    computeValues();
    drawText();
    drawLegend();
    drawMap();
    drawBars();
    drawSmallMultiples();
    highlight();
    describeView();
    writeUrl();
  }

  function highlight() {
    const hovered = d => d.properties.iso && d.properties.iso === state.hover;
    countryPaths
      .attr("stroke", d => hovered(d) ? "black" : "#777")
      .attr("stroke-width", d => hovered(d) ? 1.5 : 0.5)
      .filter(hovered)
      .raise();
    barGroup.selectAll("g").attr("opacity", d => state.hover && d.iso !== state.hover ? 0.45 : 1);
    smallSvg.selectAll("g.panel").select(".frame")
      .attr("stroke", d => d.iso === state.hover ? "#333" : "#ddd")
      .attr("stroke-width", d => d.iso === state.hover ? 1.5 : 1);
  }

  function targetMode(iso) {
    const preferred = showsOrigins() ? "from" : "into";
    if (preferred === "into" && hostSet.has(iso)) return "into";
    if (preferred === "from" && originSet.has(iso)) return "from";
    if (hostSet.has(iso)) return "into";
    if (originSet.has(iso)) return "from";
    return null;
  }

  function canFollow(iso) {
    if (!iso || isUnknown(iso)) return false;
    if (state.mode !== "all" && iso === state.country) return false;
    return targetMode(iso) !== null;
  }

  function follow(iso) {
    if (!canFollow(iso)) return;
    hideTip();
    setCountry(targetMode(iso), iso);
  }

  function showTip(event, iso, fallbackName) {
    const name = isUnknown(iso) ? label(iso) : iso ? (nameOf.get(iso) || iso) : fallbackName;
    const d = itemByIso.get(iso);
    let html = `<strong>${name}</strong><br>`;
    if (state.mode !== "all" && iso === state.country) {
      html += "Selected country";
    } else if (!d) {
      html += state.mode === "into" ? `No refugees from here recorded in ${label(state.country)}, ${rangeText()}`
        : state.mode === "from" ? `No refugees from ${label(state.country)} recorded here, ${rangeText()}`
        : hostSet.has(iso) || originSet.has(iso) ? `No recorded refugees, ${rangeText()}` : "Not covered in the UNHCR data";
    } else {
      const who = state.mode === "into" ? `living in ${label(state.country)}` : state.mode === "from" ? `from ${label(state.country)}` : state.side === "origins" ? "from here living abroad" : "hosted";
      html += `${d3.format(",.0f")(d.count)} refugees ${who} per year on average, ${rangeText()}`;
      if (state.mode !== "into") {
        html += d.rate === null ? "<br>Population not available" : `<br>${fmtRate(d.rate)} per 1,000 residents (population ${fmt(d.pop)})`;
      }
    }
    if (canFollow(iso)) {
      html += targetMode(iso) === "from"
        ? `<br><span style="color:#666">Click to see where refugees from ${name} went</span>`
        : `<br><span style="color:#666">Click to see who is living in ${name}</span>`;
    }
    const [x, y] = d3.pointer(event, root.node());
    tooltip.style("display", null).html(html)
      .style("left", `${Math.min(x + 14, width - 260)}px`)
      .style("top", `${y + 14}px`);
  }

  function hideTip() {
    tooltip.style("display", "none");
  }

  function zoomToSelection() {
    if (state.mode === "all") {
      mapSvg.transition().duration(750).call(zoom.transform, d3.zoomIdentity);
      return;
    }
    const partners = items
      .filter(d => !isUnknown(d.iso))
      .sort((a, b) => b.count - a.count)
      .slice(0, 5)
      .map(d => d.iso);
    const wanted = new Set([state.country, ...partners]);
    const features = world.features.filter(f => wanted.has(f.properties.iso));
    if (!features.length) return;
    const [[x0, y0], [x1, y1]] = path.bounds({type: "FeatureCollection", features});
    const k = Math.max(1, Math.min(8, 0.85 / Math.max((x1 - x0) / mapWidth, (y1 - y0) / mapHeight)));
    const transform = d3.zoomIdentity
      .translate(mapWidth / 2, mapHeight / 2)
      .scale(k)
      .translate(-(x0 + x1) / 2, -(y0 + y1) / 2);
    mapSvg.transition().duration(750).call(zoom.transform, transform);
  }

  function setCountry(mode, iso) {
    state.mode = mode;
    state.country = iso;
    searchInput.property("value", iso ? label(iso) : "");
    drawTimeline();
    update();
    zoomToSelection();
  }

  applyView(readUrl());
  return root.node();
}

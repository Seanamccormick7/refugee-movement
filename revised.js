export function revisedExplorer(flows, countries, world, population) {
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
  const fmt = v => v >= 1000 ? d3.format(".3~s")(v).replace("G", "B") : d3.format(",.0f")(v);
  const fmtRate = v => v >= 10 ? d3.format(",.0f")(v) : d3.format(".1f")(v);
  const popOf = d3.rollup(population, v => v[0].pop, d => d.iso, d => d.year);
  const hostRows = flows.filter(d => d.host !== "UNK");

  const state = {range: [endYear, endYear], perCapita: false, asylum: false, hover: null};
  let current = [];

  const countColor = d3.scaleThreshold()
    .domain([1000, 10000, 50000, 100000, 500000, 1000000])
    .range(d3.schemeOrRd[7]);
  const rateColor = d3.scaleThreshold()
    .domain([1, 5, 20, 50, 100])
    .range(d3.schemePurples[6]);
  const noneColor = "#e3e3e3";

  const amount = r => r.refugees + (state.asylum ? r.asylum_seekers : 0);
  const valueOf = d => state.perCapita ? d.rate : d.count;
  const colorOf = d => state.perCapita ? rateColor(d.rate) : countColor(d.count);

  const root = d3.create("div")
    .style("font", "12px sans-serif")
    .style("max-width", `${width}px`)
    .style("position", "relative");

  root.append("h2")
    .style("margin", "0 0 4px")
    .style("font", "bold 20px sans-serif")
    .text("Which countries host the world's refugees?");
  root.append("p")
    .style("margin", "0 0 10px")
    .style("color", "#555")
    .style("max-width", "760px")
    .text("The map and the ranking show how many refugees each country was hosting. Switch to per 1,000 residents to see how heavy that load was for the country's own population. Drag across the timeline or click a year to change the years shown.");

  const controls = root.append("div")
    .style("display", "flex")
    .style("flex-wrap", "wrap")
    .style("gap", "18px")
    .style("align-items", "center")
    .style("margin-bottom", "8px");

  const measureGroup = controls.append("span");
  measureGroup.append("span").text("Show ");
  for (const [value, label] of [[false, "total refugees"], [true, "per 1,000 residents"]]) {
    const option = measureGroup.append("label").style("margin-right", "8px");
    option.append("input")
      .attr("type", "radio")
      .attr("name", "measure")
      .property("checked", value === state.perCapita)
      .on("change", () => { state.perCapita = value; update(); });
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
    .on("pointerenter", (event, d) => { state.hover = d.properties.iso; highlight(); })
    .on("pointermove", (event, d) => showTip(event, d.properties.iso, d.properties.name))
    .on("pointerleave", () => { state.hover = null; highlight(); hideTip(); });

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
  const barMargin = {top: 44, right: 12, left: 128};
  const bx = d3.scaleLinear().range([barMargin.left, barWidth - barMargin.right]);
  const by = d3.scaleBand().range([barMargin.top, barHeight - 6]).padding(0.18);
  const barGroup = barSvg.append("g");

  const timeRow = root.append("div")
    .style("display", "flex")
    .style("align-items", "center")
    .style("gap", "10px")
    .style("margin-top", "6px");
  const timeSvg = timeRow.append("svg")
    .attr("width", width - 90)
    .attr("height", timeHeight)
    .attr("viewBox", [0, 0, width - 90, timeHeight])
    .style("max-width", "100%")
    .style("height", "auto");
  timeRow.append("button")
    .text("All years")
    .on("click", () => setRange([startYear, endYear]));

  const timeWidth = width - 90;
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
    .text("Counts are refugees plus other people in need of international protection, recorded by UNHCR at the end of each year (asylum seekers optional). People are counted again every year they remain displaced, so a range of years shows the average number hosted per year, not a sum. Per 1,000 residents divides that average by the host's average population over the same years. UNHCR records which country people fled and where they live now, not the routes they took. Sources: UNHCR Refugee Data Finder, CC BY 4.0; World Bank, Population, total (SP.POP.TOTL).");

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
  }

  function drawTimeline() {
    const totals = d3.rollup(hostRows, v => d3.sum(v, amount), r => r.year);
    const timeline = d3.range(startYear, endYear + 1).map(year => ({year, value: totals.get(year) || 0}));
    ty.domain([0, d3.max(timeline, d => d.value)]).nice();
    yAxisGroup.call(d3.axisLeft(ty).ticks(4).tickFormat(fmt))
      .call(g => g.selectAll(".tick line").attr("x2", timeWidth - tm.left - tm.right).attr("stroke-opacity", 0.1));
    areaPath.datum(timeline).attr("d", d3.area().x(d => tx(d.year)).y0(ty(0)).y1(d => ty(d.value)));
    linePath.datum(timeline).attr("d", d3.line().x(d => tx(d.year)).y(d => ty(d.value)));
    const peak = d3.greatest(timeline, d => d.value);
    peakLabel.text(`Refugees hosted worldwide: peak of ${fmt(peak.value)} in ${peak.year}`);
  }

  function computeValues() {
    const [y0, y1] = state.range;
    const years = y1 - y0 + 1;
    const rows = hostRows.filter(r => r.year >= y0 && r.year <= y1);
    const byHost = d3.rollup(rows, v => d3.sum(v, amount), r => r.host);
    current = [];
    for (const [host, sum] of byHost) {
      if (sum <= 0) continue;
      const count = sum / years;
      const pops = d3.range(y0, y1 + 1).map(y => popOf.get(host)?.get(y)).filter(p => p > 0);
      const pop = pops.length ? d3.mean(pops) : null;
      current.push({host, count, pop, rate: pop ? count / pop * 1000 : null});
    }
  }

  function rangeText() {
    const [y0, y1] = state.range;
    return y0 === y1 ? `${y0}` : `${y0}–${y1}`;
  }

  function drawLegend() {
    const scale = state.perCapita ? rateColor : countColor;
    const labelFor = i => {
      if (i === 0) return state.perCapita ? "<1" : "<1K";
      const v = scale.domain()[i - 1];
      return state.perCapita ? `${v}+` : `${fmt(v)}+`;
    };
    const items = [{fill: noneColor, label: "None"}, ...scale.range().map((c, i) => ({fill: c, label: labelFor(i)}))];
    legend.selectAll("g")
      .data(items)
      .join(enter => {
        const g = enter.append("g");
        g.append("rect").attr("width", 14).attr("height", 12).attr("stroke", "#bbb").attr("stroke-width", 0.5);
        g.append("text").attr("x", 18).attr("y", 10);
        return g;
      })
      .attr("transform", (d, i) => `translate(${i * 64},0)`)
      .call(g => g.select("rect").attr("fill", d => d.fill))
      .call(g => g.select("text").text(d => d.label));
    legendNote.text(state.perCapita
      ? `Refugees hosted per 1,000 residents, average per year, ${rangeText()}`
      : `Refugees hosted, average per year, ${rangeText()}`);
  }

  function update() {
    computeValues();
    rangeLabel.text(`Years selected: ${rangeText()}  (drag to change, click a year to pick just that year)`);
    const byHost = new Map(current.map(d => [d.host, d]));
    countryPaths.attr("fill", f => {
      const d = byHost.get(f.properties.iso);
      if (!d || (state.perCapita && d.rate === null)) return noneColor;
      return colorOf(d);
    });
    drawLegend();

    const top = current
      .filter(d => valueOf(d) !== null)
      .sort((a, b) => valueOf(b) - valueOf(a))
      .slice(0, 10);
    barTitle.text(`Top host countries, ${rangeText()}`);
    barSubtitle.text(state.perCapita ? "Refugees per 1,000 residents, average per year" : "Refugees hosted, average per year");
    bx.domain([0, d3.max(top, valueOf) || 1]);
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
      .on("pointerenter", (event, d) => { state.hover = d.host; highlight(); })
      .on("pointermove", (event, d) => showTip(event, d.host))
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
          const n = shortName(d.host);
          return n.length > 18 ? `${n.slice(0, 17)}…` : n;
        }))
      .call(g => g.select(".value")
        .attr("y", by.bandwidth() / 2)
        .text(d => state.perCapita ? fmtRate(d.rate) : fmt(d.count))
        .each(function(d) {
          const inside = bx(valueOf(d)) - bx(0) > this.textContent.length * 6.6 + 10;
          d3.select(this)
            .attr("x", inside ? bx(valueOf(d)) - 4 : bx(valueOf(d)) + 4)
            .attr("text-anchor", inside ? "end" : "start")
            .attr("fill", inside && d3.lab(colorOf(d)).l < 60 ? "white" : "black");
        }));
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
    const d = current.find(c => c.host === iso);
    let html = `<strong>${name}</strong><br>`;
    if (!d) {
      html += `No recorded refugees, ${rangeText()}`;
    } else {
      html += `${d3.format(",.0f")(d.count)} refugees hosted per year on average, ${rangeText()}`;
      html += d.rate === null
        ? "<br>Population not available"
        : `<br>${fmtRate(d.rate)} per 1,000 residents (population ${fmt(d.pop)})`;
    }
    const [x, y] = d3.pointer(event, root.node());
    tooltip.style("display", null).html(html)
      .style("left", `${Math.min(x + 14, width - 260)}px`)
      .style("top", `${y + 14}px`);
  }

  function hideTip() {
    tooltip.style("display", "none");
  }

  drawTimeline();
  setRange(state.range);
  return root.node();
}

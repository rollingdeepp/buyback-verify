import { useEffect, useRef } from "react";
import * as d3 from "d3";

type Band = { from: number; to: number; color: string };

// 270-degree radial speedometer driven by d3 arcs + needle.
// This is the shared "d3-radial" engine for every cockpit panel.
export function RadialGauge({
  value,
  max,
  label,
  unit = "",
  size = 210,
  bands,
}: {
  value: number;
  max: number;
  label: string;
  unit?: string;
  size?: number;
  bands?: Band[];
}) {
  const ref = useRef<SVGSVGElement | null>(null);
  useEffect(() => {
    const svg = d3.select(ref.current);
    svg.selectAll("*").remove();
    const W = size;
    const H = size * 0.82;
    const cx = W / 2;
    const cy = H * 0.86;
    const R = W * 0.42;
    const START = -Math.PI * 0.75;
    const END = Math.PI * 0.75;
    const safeMax = max > 0 ? max : 1;
    const clamped = Math.max(0, Math.min(safeMax, value));
    const ang = (v: number) => START + (END - START) * (v / safeMax);

    const g = svg
      .append("g")
      .attr("transform", `translate(${cx},${cy})`);

    // track
    g.append("path")
      .attr(
        "d",
        d3
          .arc<any>()
          .innerRadius(R - 13)
          .outerRadius(R)
          .startAngle(START)
          .endAngle(END)({} as any) as string
      )
      .attr("fill", "#16202c");

    // colored severity bands (optional)
    if (bands && bands.length) {
      bands.forEach((b: Band, _i: number) => {
        g.append("path")
          .attr(
            "d",
            d3
              .arc<any>()
              .innerRadius(R - 13)
              .outerRadius(R)
              .startAngle(ang(b.from))
              .endAngle(ang(b.to))({} as any) as string
          )
          .attr("fill", b.color)
          .attr("opacity", 0.32);
      });
    }

    // value arc (animated)
    const valuePath = g
      .append("path")
      .attr("fill", "#e11d2a")
      .attr("filter", "drop-shadow(0 0 6px rgba(225,29,42,0.6))");
    valuePath
      .transition()
      .duration(850)
      .ease(d3.easeCubicOut)
      .attrTween("d", function () {
        const i = d3.interpolate(0, clamped);
        return (t: number) =>
          d3
            .arc<any>()
            .innerRadius(R - 13)
            .outerRadius(R)
            .startAngle(START)
            .endAngle(ang(i(t)))({} as any) as string;
      });

    // ticks
    const ticks = 9;
    d3.range(ticks + 1).forEach((i: number) => {
      const a = START + ((END - START) * i) / ticks - Math.PI / 2;
      const major = i % 2 === 0;
      const r0 = R - 15;
      const r1 = R - (major ? 22 : 19);
      g.append("line")
        .attr("x1", Math.cos(a) * r0)
        .attr("y1", Math.sin(a) * r0)
        .attr("x2", Math.cos(a) * r1)
        .attr("y2", Math.sin(a) * r1)
        .attr("stroke", major ? "#445566" : "#2a3744")
        .attr("stroke-width", major ? 1.6 : 1);
    });

    // needle
    const needleAng = ang(clamped) - Math.PI / 2;
    const needle = g
      .append("line")
      .attr("x1", 0)
      .attr("y1", 0)
      .attr("x2", 0)
      .attr("y2", -(R - 24))
      .attr("stroke", "#ffffff")
      .attr("stroke-width", 2.6)
      .attr("stroke-linecap", "round");
    needle
      .transition()
      .duration(850)
      .ease(d3.easeCubicOut)
      .attrTween("transform", function () {
        const i = d3.interpolate(START - Math.PI / 2 + Math.PI / 2, needleAng + Math.PI / 2);
        return (t: number) => `rotate(${(i(t) * 180) / Math.PI})`;
      });
    g.append("circle").attr("r", 6).attr("fill", "#e11d2a");

    // center readout
    g.append("text")
      .attr("text-anchor", "middle")
      .attr("y", -R * 0.34)
      .attr("fill", "#eef3f8")
      .attr("font-family", "ui-monospace, monospace")
      .attr("font-weight", 700)
      .attr("font-size", 22)
      .text(`${Math.round(value)}${unit}`);
    g.append("text")
      .attr("text-anchor", "middle")
      .attr("y", -R * 0.34 + 16)
      .attr("fill", "#5a6878")
      .attr("font-family", "ui-monospace, monospace")
      .attr("font-size", 9.5)
      .attr("letter-spacing", "0.12em")
      .text(label.toUpperCase());
  }, [value, max, label, unit, size, bands]);

  return <svg ref={ref} className="gauge" width={size} height={size * 0.82} />;
}

// Full-ring counter dial for cockpit metrics (counts, balances).
export function CountDial({
  value,
  max,
  label,
  size = 120,
}: {
  value: number;
  max: number;
  label: string;
  size?: number;
}) {
  const ref = useRef<SVGSVGElement | null>(null);
  useEffect(() => {
    const svg = d3.select(ref.current);
    svg.selectAll("*").remove();
    const cx = size / 2;
    const cy = size / 2;
    const R = size * 0.38;
    const safeMax = max > 0 ? max : 1;
    const frac = Math.max(0, Math.min(1, value / safeMax));
    const g = svg.append("g").attr("transform", `translate(${cx},${cy})`);

    g.append("path")
      .attr(
        "d",
        d3
          .arc<any>()
          .innerRadius(R - 7)
          .outerRadius(R)
          .startAngle(0)
          .endAngle(2 * Math.PI)({} as any) as string
      )
      .attr("fill", "#16202c");

    const prog = g
      .append("path")
      .attr("fill", "#e11d2a")
      .attr("filter", "drop-shadow(0 0 5px rgba(225,29,42,0.5))");
    prog
      .transition()
      .duration(750)
      .ease(d3.easeCubicOut)
      .attrTween("d", function () {
        const i = d3.interpolate(0, 2 * Math.PI * frac);
        return (t: number) =>
          d3
            .arc<any>()
            .innerRadius(R - 7)
            .outerRadius(R)
            .startAngle(0)
            .endAngle(i(t))({} as any) as string;
      });

    g.append("text")
      .attr("text-anchor", "middle")
      .attr("y", 2)
      .attr("fill", "#eef3f8")
      .attr("font-family", "ui-monospace, monospace")
      .attr("font-weight", 800)
      .attr("font-size", size * 0.26)
      .text(String(value));
    g.append("text")
      .attr("text-anchor", "middle")
      .attr("y", size * 0.2)
      .attr("fill", "#5a6878")
      .attr("font-family", "ui-monospace, monospace")
      .attr("font-size", 9)
      .attr("letter-spacing", "0.1em")
      .text(label.toUpperCase());
  }, [value, max, label, size]);

  return <svg ref={ref} className="gauge" width={size} height={size} />;
}

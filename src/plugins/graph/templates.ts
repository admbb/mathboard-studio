import type { GraphConfig } from "./types";
import { TRACE_COLORS, createDefaultAxisConfig } from "./types";

export interface PlotTemplate {
  name: string;
  description: string;
  config: GraphConfig;
}

export const plotTemplates: PlotTemplate[] = [
  {
    name: "一次函数",
    description: "y = x",
    config: {
      functions: [{ expression: "x", color: TRACE_COLORS[0], label: "y = x" }],
      dataTraces: [],
      axis: createDefaultAxisConfig(),
      width: 500,
      height: 400,
      backgroundColor: "transparent",
    },
  },
  {
    name: "抛物线",
    description: "y = x\u00B2",
    config: {
      functions: [
        { expression: "x^2", color: TRACE_COLORS[0], label: "y = x\u00B2" },
      ],
      dataTraces: [],
      axis: { ...createDefaultAxisConfig(), yMin: -2, yMax: 20 },
      width: 500,
      height: 400,
      backgroundColor: "transparent",
    },
  },
  {
    name: "三角函数",
    description: "sin(x) 和 cos(x)",
    config: {
      functions: [
        { expression: "sin(x)", color: TRACE_COLORS[0], label: "sin(x)" },
        { expression: "cos(x)", color: TRACE_COLORS[1], label: "cos(x)" },
      ],
      dataTraces: [],
      axis: {
        xMin: -2 * Math.PI,
        xMax: 2 * Math.PI,
        yMin: -1.5,
        yMax: 1.5,
        xLabel: "x",
        yLabel: "y",
        showGrid: true,
      },
      width: 500,
      height: 400,
      backgroundColor: "transparent",
    },
  },
  {
    name: "单位圆",
    description: "\u00B1\u221A(1 \u2212 x\u00B2)",
    config: {
      functions: [
        {
          expression: "sqrt(1 - x^2)",
          color: TRACE_COLORS[0],
          label: "上半圆",
        },
        {
          expression: "-sqrt(1 - x^2)",
          color: TRACE_COLORS[0],
          label: "下半圆",
        },
      ],
      dataTraces: [],
      axis: {
        xMin: -1.5,
        xMax: 1.5,
        yMin: -1.5,
        yMax: 1.5,
        xLabel: "x",
        yLabel: "y",
        showGrid: true,
      },
      width: 450,
      height: 450,
      backgroundColor: "transparent",
    },
  },
  {
    name: "数轴",
    description: "从 −10 到 10 的水平数轴",
    config: {
      functions: [
        { expression: "0", color: TRACE_COLORS[0], label: "" },
      ],
      dataTraces: [],
      axis: {
        xMin: -10,
        xMax: 10,
        yMin: -1,
        yMax: 1,
        xLabel: "",
        yLabel: "",
        showGrid: false,
        tickInterval: 1,
      },
      width: 600,
      height: 150,
      backgroundColor: "transparent",
    },
  },
  {
    name: "指数增长",
    description: "y = e\u02E3",
    config: {
      functions: [
        { expression: "exp(x)", color: TRACE_COLORS[0], label: "y = e\u02E3" },
      ],
      dataTraces: [],
      axis: {
        xMin: -3,
        xMax: 3,
        yMin: -1,
        yMax: 20,
        xLabel: "x",
        yLabel: "y",
        showGrid: true,
      },
      width: 500,
      height: 400,
      backgroundColor: "transparent",
    },
  },
  {
    name: "绝对值函数",
    description: "y = |x|",
    config: {
      functions: [
        { expression: "abs(x)", color: TRACE_COLORS[0], label: "y = |x|" },
      ],
      dataTraces: [],
      axis: createDefaultAxisConfig(),
      width: 500,
      height: 400,
      backgroundColor: "transparent",
    },
  },
];

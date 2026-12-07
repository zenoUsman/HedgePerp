"use client";

import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { PayoffPoint } from "@/lib/hedge-math";

interface PayoffChartProps {
  data: PayoffPoint[];
}

export function PayoffChart({ data }: PayoffChartProps) {
  return (
    <div className="h-[320px] sm:h-[360px] w-full">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 12, right: 8, left: 0, bottom: 4 }}>
          <CartesianGrid strokeDasharray="2 4" stroke="var(--border)" vertical={false} />
          <XAxis
            dataKey="label"
            stroke="var(--muted-foreground)"
            fontSize={11}
            tickLine={false}
            axisLine={false}
          />
          <YAxis
            orientation="right"
            stroke="var(--muted-foreground)"
            fontSize={11}
            tickLine={false}
            axisLine={false}
            tickFormatter={(val: number) => `$${val}`}
            width={66}
          />
          <ReferenceLine y={0} stroke="var(--muted-foreground)" strokeOpacity={0.35} />
          <Tooltip
            contentStyle={{
              backgroundColor: "var(--popover)",
              borderColor: "var(--border)",
              borderRadius: "4px",
              fontSize: "12px",
              color: "var(--popover-foreground)",
              padding: "6px 10px",
            }}
            formatter={(value, name) => {
              const num = Number(value ?? 0);
              return [
                `${num >= 0 ? "+" : ""}$${num.toLocaleString("en-US", {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}`,
                name === "hedgedPnl" ? "Event-Hedged PnL" : "Unhedged Perp PnL",
              ];
            }}
            labelFormatter={(label) => `Underlying Move: ${label}`}
          />
          <Line
            type="monotone"
            dataKey="unhedgedPnl"
            name="unhedgedPnl"
            stroke="var(--muted-foreground)"
            strokeWidth={1.5}
            strokeDasharray="4 4"
            dot={false}
            activeDot={{ r: 3.5 }}
          />
          <Line
            type="monotone"
            dataKey="hedgedPnl"
            name="hedgedPnl"
            stroke="var(--positive)"
            strokeWidth={2.25}
            dot={{ r: 2.5, fill: "var(--positive)" }}
            activeDot={{ r: 4.5, fill: "var(--positive)" }}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

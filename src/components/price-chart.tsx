"use client";

import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

export interface PricePoint {
  time: string;
  price: number;
}

interface PriceChartProps {
  data: PricePoint[];
  asset: string;
}

export function PriceChart({ data, asset }: PriceChartProps) {
  if (data.length === 0) {
    return (
      <div className="flex h-[320px] sm:h-[360px] w-full items-center justify-center text-xs text-muted-foreground">
        Loading live {asset} market feed...
      </div>
    );
  }

  const prices = data.map((d) => d.price);
  const min = Math.min(...prices);
  const max = Math.max(...prices);
  const padding = (max - min) * 0.14 || max * 0.01;
  const isUp = prices[prices.length - 1] >= prices[0];
  const strokeColor = isUp ? "var(--positive)" : "var(--negative)";

  return (
    <div className="h-[320px] sm:h-[360px] w-full">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 12, right: 8, left: 0, bottom: 4 }}>
          <defs>
            <linearGradient id="terminalPriceFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={strokeColor} stopOpacity={0.14} />
              <stop offset="100%" stopColor={strokeColor} stopOpacity={0.0} />
            </linearGradient>
          </defs>
          <CartesianGrid
            strokeDasharray="2 4"
            stroke="var(--border)"
            vertical={false}
          />
          <XAxis
            dataKey="time"
            stroke="var(--muted-foreground)"
            fontSize={11}
            tickLine={false}
            axisLine={false}
            minTickGap={32}
          />
          <YAxis
            orientation="right"
            domain={[min - padding, max + padding]}
            stroke="var(--muted-foreground)"
            fontSize={11}
            tickLine={false}
            axisLine={false}
            tickFormatter={(val: number) => `$${val.toLocaleString("en-US")}`}
            width={70}
          />
          <Tooltip
            contentStyle={{
              backgroundColor: "var(--popover)",
              borderColor: "var(--border)",
              borderRadius: "4px",
              fontSize: "12px",
              color: "var(--popover-foreground)",
              padding: "6px 10px",
            }}
            formatter={(value) => {
              const num = Number(value ?? 0);
              return [
                `$${num.toLocaleString("en-US", {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}`,
                asset,
              ];
            }}
          />
          <Area
            type="monotone"
            dataKey="price"
            stroke={strokeColor}
            strokeWidth={1.75}
            fill="url(#terminalPriceFill)"
            dot={false}
            activeDot={{ r: 3.5, strokeWidth: 0, fill: strokeColor }}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

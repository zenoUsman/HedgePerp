import { NextRequest, NextResponse } from "next/server";
import { deleteOrder, getAllOrders } from "@/lib/orders-db";

export async function GET(req: NextRequest) {
  const wallet = req.nextUrl.searchParams.get("wallet");
  const orders = await getAllOrders();
  const filtered = wallet
    ? orders.filter((o) => o.walletAddress === wallet || o.walletAddress === "Devnet Simulation")
    : orders;
  return NextResponse.json({ orders: filtered });
}

export async function DELETE(req: NextRequest) {
  const orderId = req.nextUrl.searchParams.get("orderId");
  if (!orderId) {
    return NextResponse.json({ error: "Missing orderId" }, { status: 400 });
  }
  const removed = await deleteOrder(orderId);
  return NextResponse.json({ removed });
}

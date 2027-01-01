import crypto from "node:crypto";
import { addLedgerEntry, createOrGetAccount, getSystemBotId } from "./store.js";

export const TREASURY_ACCOUNT = "Main Trading Treasury";
export const GATEWAYS = ["Meezan Bank", "NayaPay", "Stripe Integration"];
export const MAX_AMOUNT = 1_000_000.0;
export const FEE_RATE = 0.01;

export function createMockPaymentIntent(amount, gateway = "Meezan Bank") {
  if (!GATEWAYS.includes(gateway)) {
    throw new Error(`Unknown gateway '${gateway}'. Choose one of: ${GATEWAYS.join(", ")}.`);
  }
  if (typeof amount !== "number" || !Number.isFinite(amount) || amount <= 0) {
    throw new Error("Amount must be a positive number.");
  }
  if (amount > MAX_AMOUNT) {
    throw new Error(`Amount exceeds the single-transaction limit of $${MAX_AMOUNT.toLocaleString("en-US")}.`);
  }

  const roundedAmount = Math.round(amount * 100) / 100;
  const fee = Math.round(roundedAmount * FEE_RATE * 100) / 100;
  const net = Math.round((roundedAmount - fee) * 100) / 100;
  const account = createOrGetAccount(TREASURY_ACCOUNT);
  const refId = `TXN-${gateway.slice(0, 3).toUpperCase()}-${crypto.randomBytes(5).toString("hex").toUpperCase()}`;

  const seq = addLedgerEntry({
    account_id: account.id,
    bot_id: getSystemBotId(),
    entry_type: "DEPOSIT",
    cash_delta: net,
    invested_delta: 0.0,
    fee_amount: fee,
    realized_pnl: 0.0,
    symbol: "USD",
    side: "BUY",
    quantity: roundedAmount,
    price: 1.0,
    metadata: {
      gateway,
      mode: "SIMULATED",
      reference_id: refId,
      status: "SETTLED",
    },
    client_order_id: refId,
  });

  return {
    status: "SUCCESS",
    reference_id: refId,
    ledger_seq: seq,
    amount: roundedAmount,
    fee,
    net_credited: net,
    gateway,
    timestamp: new Date().toISOString(),
  };
}

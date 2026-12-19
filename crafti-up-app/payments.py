# Production Payments Layer for Crafti Up
import os
import uuid
from datetime import datetime, timezone
import firm_db

try:  # Stripe is optional: the ledger-backed gateways work without it.
    import stripe
except ImportError:  # pragma: no cover
    stripe = None

TREASURY_ACCOUNT = "Main Trading Treasury"
GATEWAYS = ("Meezan Bank", "NayaPay", "Stripe Integration")
MAX_AMOUNT = 1_000_000.0
FEE_RATE = 0.01

# Securely load Stripe keys
if stripe is not None:
    stripe.api_key = os.getenv("STRIPE_SECRET_KEY", "sk_test_mock_key")
WEBHOOK_SECRET = os.getenv("STRIPE_WEBHOOK_SECRET", "whsec_mock")

def create_mock_payment_intent(amount: float, gateway: str = "Meezan Bank"):
    """Record a gateway deposit on the hash-chained ledger (simulated settlement).

    The fee is deducted, so the treasury is credited with the net amount.
    """
    if gateway not in GATEWAYS:
        raise ValueError(f"Unknown gateway '{gateway}'. Choose one of: {', '.join(GATEWAYS)}.")
    if not isinstance(amount, (int, float)) or amount != amount or amount <= 0:
        raise ValueError("Amount must be a positive number.")
    if amount > MAX_AMOUNT:
        raise ValueError(f"Amount exceeds the single-transaction limit of ${MAX_AMOUNT:,.0f}.")
    amount = round(float(amount), 2)
    fee = round(amount * FEE_RATE, 2)
    net = round(amount - fee, 2)
    account = firm_db.create_or_get_account(TREASURY_ACCOUNT)
    ref_id = f"TXN-{gateway[:3].upper()}-{uuid.uuid4().hex[:10].upper()}"
    seq = firm_db.add_ledger_entry(
        account_id=account["id"],
        bot_id=firm_db.get_system_bot_id(),
        entry_type="DEPOSIT",
        cash_delta=net,
        invested_delta=0.0,
        fee_amount=fee,
        realized_pnl=0.0,
        symbol="USD",
        side="BUY",
        quantity=amount,
        price=1.0,
        metadata={"gateway": gateway, "mode": "SIMULATED", "reference_id": ref_id, "status": "SETTLED"},
        client_order_id=ref_id,
    )
    return {
        "status": "SUCCESS",
        "reference_id": ref_id,
        "ledger_seq": seq,
        "amount": amount,
        "fee": fee,
        "net_credited": net,
        "gateway": gateway,
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }

def process_stripe_charge(account_id: int, session_id: str):
    """
    Retrieves a Stripe Checkout Session, processes real funds,
    and creates a cryptographically chained DEPOSIT ledger entry.
    """
    if stripe is None:
        return False, "Stripe SDK is not installed."
    try:
        session = stripe.checkout.Session.retrieve(session_id)
        if session.payment_status == "paid":
            amount_usd = session.amount_total / 100.0  # Stripe amounts are in cents
            customer_email = session.customer_details.email
            client_ref_id = session.client_reference_id or f"STRIPE-{session.id[:12]}"
            
            print(f"[PAYMENTS] Confirmed payment of ${amount_usd:,.2f} from {customer_email}")
            
            # Record the transaction securely in the ledger without test seeding
            firm_db.add_ledger_entry(
                account_id=account_id,
                bot_id=firm_db.get_system_bot_id(),
                entry_type="DEPOSIT",
                cash_delta=amount_usd,
                invested_delta=0.0,
                fee_amount=0.0,
                realized_pnl=0.0,
                symbol="USD",
                side="BUY",
                quantity=amount_usd,
                price=1.0,
                metadata={
                    "gateway": "Stripe Checkout",
                    "session_id": session.id,
                    "customer_email": customer_email,
                    "mode": "production"
                },
                client_order_id=client_ref_id
            )
            return True, f"Deposit of ${amount_usd:,.2f} processed."
    except Exception as e:
        return False, f"Payment Processing Failure: {str(e)}"
    return False, "Session not paid."

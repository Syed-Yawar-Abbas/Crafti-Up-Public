
import os
import stripe
import sqlite3
from datetime import datetime
import firm_db

# Securely load the Stripe Secret Key
stripe.api_key = os.getenv("STRIPE_SECRET_KEY")
WEBHOOK_SECRET = os.getenv("STRIPE_WEBHOOK_SECRET")

def process_stripe_charge(account_id: int, session_id: str):
    """
    Retrieves a Stripe Checkout Session, processes real funds,
    and creates a cryptographically chained DEPOSIT ledger entry.
    """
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
                bot_id=1,  # System bot id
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

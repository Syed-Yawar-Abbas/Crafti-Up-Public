import numpy as np
import pandas as pd
import sqlite3
import json
import uuid
from datetime import datetime
from firm_db import DB_PATH, write_lock, add_ledger_entry

# Fallback classifier simulating River classification logic for environments lacking River installation
try:
    from river import forest
    HAS_RIVER = True
except ImportError:
    HAS_RIVER = False

class RiverMockClassifier:
    """Fallback online ML model simulating incremental updates with bounded state."""
    def __init__(self):
        self.weights = {"mean_reversion_5": -0.1, "momentum_5": 0.1, "volatility_ratio": 0.05}
        self.bias = 0.5

    def predict_proba_one(self, x):
        score = self.bias + sum(x.get(k, 0.0) * v for k, v in self.weights.items())
        prob = 1.0 / (1.0 + np.exp(-np.clip(score, -10.0, 10.0)))
        return {0: 1.0 - prob, 1: prob}

    def learn_one(self, x, y):
        pred = self.predict_proba_one(x)[1]
        error = y - pred
        for k in self.weights.keys():
            self.weights[k] += 0.05 * error * x.get(k, 0.0)
        self.bias += 0.05 * error

# Instantiate a global instance of our model
ML_MODEL = forest.AMFClassifier() if HAS_RIVER else RiverMockClassifier()

def calculate_zero_lookahead_features(df: pd.DataFrame) -> dict:
    """
    Calculates features strictly on the closed candle at iloc[-2].
    Guarantees that the forming candle at iloc[-1] cannot contaminate signals.
    """
    if len(df) < 15:
        raise ValueError("Insufficient historical bars to compute lookback features safely.")

    # Slice strictly up to closed candle
    closed_data = df.iloc[:-1] # excludes the forming row (iloc[-1])
    target_row = closed_data.iloc[-1] # index -2 relative to original df

    # Feature 1: Momentum over past 5 candles
    close_prices = closed_data['close'].values
    mom5 = (close_prices[-1] / close_prices[-6]) - 1.0 if len(close_prices) >= 6 else 0.0

    # Feature 2: Mean Reversion metric (distance from EMA)
    ema10 = closed_data['close'].ewm(span=10, adjust=False).mean().values[-1]
    dist_ema = (target_row['close'] / ema10) - 1.0

    # Feature 3: Volatility Ratio
    highs = closed_data['high'].values
    lows = closed_data['low'].values
    ranges = highs[-5:] - lows[-5:]
    vol_ratio = (target_row['high'] - target_row['low']) / (np.mean(ranges) + 1e-8)

    # Volatility indicator for ATR
    atr = np.mean(highs[-14:] - lows[-14:])

    return {
        "timestamp": str(target_row['timestamp']),
        "close": float(target_row['close']),
        "atr": float(atr),
        "features": {
            "momentum_5": float(mom5),
            "mean_reversion_5": float(dist_ema),
            "volatility_ratio": float(vol_ratio)
        }
    }

class RiskEngine:
    def __init__(self, account_name: str):
        self.account_name = account_name

    def evaluate_order(self, bot_id: int, symbol: str, signal_dir: str, current_price: float, atr: float, unallocated_cash: float) -> dict:
        """
        Determines position size, stop loss, and take profit using deterministic risk parameters.
        Ensures no trade risks more than max_risk_per_trade.
        """
        if signal_dir not in ['BUY', 'SELL']:
            return {"allowed": False, "reason": "No trade signal emitted."}

        # Retrieve bot restrictions
        with write_lock:
            conn = sqlite3.connect(DB_PATH)
            conn.row_factory = sqlite3.Row
            cursor = conn.cursor()
            cursor.execute("SELECT * FROM bots WHERE id = ?", (bot_id,))
            bot = cursor.fetchone()
            if not bot:
                return {"allowed": False, "reason": "Bot registry entry not found."}

            # Retrieve account risk parameters
            cursor.execute("SELECT * FROM accounts WHERE name = ?", (self.account_name,))
            acct = cursor.fetchone()
            if acct and acct['kill_switch_active'] == 1:
                return {"allowed": False, "reason": "Account drawdown kill-switch is currently active!"}

        max_risk = bot['max_risk_per_trade'] # e.g. 0.01 (1% capital risk)
        capital_pool = unallocated_cash

        # Stop loss calculation (ATR multiplier)
        stop_distance = atr * 2.0
        if stop_distance <= 0:
            stop_distance = current_price * 0.02 # backup 2% stop

        # Position sizing math: position_size * stop_distance <= capital_pool * max_risk
        allowed_risk_amt = capital_pool * max_risk
        quantity = allowed_risk_amt / stop_distance

        # Hard caps to prevent overexposure
        max_alloc = capital_pool * 0.25 # Do not allocate more than 25% of absolute cash per trade
        if (quantity * current_price) > max_alloc:
            quantity = max_alloc / current_price

        # Final boundary check
        if quantity * current_price <= 1.0:
            return {"allowed": False, "reason": "Trade size too small (< $1.0 value)"}

        stop_loss = current_price - stop_distance if signal_dir == 'BUY' else current_price + stop_distance
        take_profit = current_price + (stop_distance * 2.0) if signal_dir == 'BUY' else current_price - (stop_distance * 2.0)

        # Create deterministic client order ID
        client_order_id = f"ORD-{uuid.uuid4().hex[:12].upper()}"

        return {
            "allowed": True,
            "quantity": float(quantity),
            "price": float(current_price),
            "stop_loss": float(stop_loss),
            "take_profit": float(take_profit),
            "client_order_id": client_order_id
        }

if __name__ == '__main__':
    # Generate simulated historical price candles (with index -1 and index -2)
    timestamps = [f"2023-11-20 12:{i:02d}:00" for i in range(20)]
    closes = [100.0 + i*0.5 + np.random.normal(0, 0.2) for i in range(20)]
    highs = [c + 0.5 for c in closes]
    lows = [c - 0.5 for c in closes]

    df_simulated = pd.DataFrame({
        'timestamp': timestamps,
        'high': highs,
        'low': lows,
        'close': closes
    })

    print("--- Simulated Data Window (iloc[-2] is the primary signal generator) ---")
    print(df_simulated.tail(3))

    # 1. Feature test
    payload = calculate_zero_lookahead_features(df_simulated)
    print(f"\nComputed Zero-Lookahead Signal Payload: {json.dumps(payload, indent=2)}")

    # 2. Online learning prediction test
    prediction = ML_MODEL.predict_proba_one(payload["features"])
    print(f"Online ML Probability (Up Direction): {prediction[1]:.4f}")

    # 3. Risk execution gate validation
    risk = RiskEngine("Main Trading Treasury")
    decision = risk.evaluate_order(
        bot_id=1,
        symbol="BTCUSDT",
        signal_dir="BUY",
        current_price=payload["close"],
        atr=payload["atr"],
        unallocated_cash=45000.00
    )
    print(f"Risk Decision Verdict:\n{json.dumps(decision, indent=2)}")

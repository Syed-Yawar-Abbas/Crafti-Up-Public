"""Make the FastAPI application directory importable during pytest collection.

The repository is not installed as a Python package; pytest may choose the
repository root as its import root depending on runner/version. Resolve the
application directory from this file rather than relying only on PYTHONPATH.
"""
from pathlib import Path
import sys

APP_DIR = Path(__file__).resolve().parents[1]
app_path = str(APP_DIR)
if app_path not in sys.path:
    sys.path.insert(0, app_path)

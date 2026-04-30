from __future__ import annotations

import json
import math
import joblib
import pickle
import sys
import warnings
from collections import defaultdict
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.preprocessing import LabelEncoder

# --- CONFIGURATION & PATHS ---
# Define paths relative to this script's directory for model, data, and metadata.
ROOT = Path(__file__).resolve().parent
MODEL_PATH = ROOT / 'random_forest_model.pkl'
TRAINING_DATA_PATH = ROOT / 'final_preprocessed_data.csv'
METADATA_PATH = ROOT / 'model_metadata.json'

# Define the exact features the model was trained on. 
# These must be provided in this order during prediction.
FEATURE_COLUMNS = [
    'item_encoded',   # Numeric ID for item name
    'type_encoded',   # Numeric ID for category/type
    'class_encoded',  # Numeric ID for demand class (frequent/moderate/rare)
    'month',          # Month of the year (1-12)
    'quarter',        # Quarter of the year (1-4)
    'month_sin',      # Cyclic encoding of month (sine)
    'month_cos',      # Cyclic encoding of month (cosine)
    'request_count',  # Average number of requests in the last 3 months
    'dept_count',     # Average number of unique departments in the last 3 months
    'lag_1',          # Quantity used in the previous month
    'lag_2',          # Quantity used 2 months ago
    'lag_3',          # Quantity used 3 months ago
    'rolling_mean_3', # Moving average of the last 3 months
    'rolling_mean_6', # Moving average of the last 6 months
    'wet_season',     # Binary flag for seasonal peak months
]


def normalize_text(value: object) -> str:
    """Standardizes text input to lowercase and trimmed strings for consistent matching."""
    return str(value or '').strip().lower()


def parse_month_start(value: object) -> pd.Timestamp:
    """Converts various date formats into a standard Timestamp representing the start of that month."""
    timestamp = pd.to_datetime(value, errors='coerce')
    if pd.isna(timestamp):
        raise ValueError(f'Invalid usage_date value: {value!r}')
    return timestamp.to_period('M').to_timestamp()


def month_key(timestamp: pd.Timestamp) -> str:
    """Formats a timestamp into a standard YYYY-MM-01 string for the output JSON."""
    return pd.Timestamp(timestamp).strftime('%Y-%m-01')


def wet_season(month: int) -> int:
    """Identifies months with high seasonal demand (May-July, Oct-Nov)."""
    return 1 if month in [5, 6, 7, 10, 11] else 0


def load_training_metadata() -> dict:
    """
    Loads encoding maps (item name -> ID) and classification thresholds.
    This ensures that the 'item_encoded' ID used during prediction matches 
    what the model learned during training.
    """
    if METADATA_PATH.exists():
        with METADATA_PATH.open('r', encoding='utf-8') as handle:
            metadata = json.load(handle)

        return {
            'item_mapping': {normalize_text(k): int(v) for k, v in (metadata.get('item_mapping') or {}).items()},
            'type_mapping': {normalize_text(k): int(v) for k, v in (metadata.get('type_mapping') or {}).items()},
            'class_mapping': {normalize_text(k): int(v) for k, v in (metadata.get('class_mapping') or {}).items()},
            'class_threshold_1': float(metadata.get('class_threshold_1') or 0.0),
            'class_threshold_2': float(metadata.get('class_threshold_2') or 0.0),
            'feature_columns': list(metadata.get('feature_columns') or FEATURE_COLUMNS),
        }

    # Fallback: Build mappings from the training CSV if metadata file is missing
    df = pd.read_csv(TRAINING_DATA_PATH)

    for column in ['item_name', 'type', 'demand_class']:
        df[column] = df[column].astype(str).str.strip().str.lower()

    item_encoder = LabelEncoder().fit(df['item_name'])
    type_encoder = LabelEncoder().fit(df['type'])
    class_encoder = LabelEncoder().fit(df['demand_class'])

    item_mapping = {normalize_text(label): int(idx) for idx, label in enumerate(item_encoder.classes_)}
    type_mapping = {normalize_text(label): int(idx) for idx, label in enumerate(type_encoder.classes_)}
    class_mapping = {normalize_text(label): int(idx) for idx, label in enumerate(class_encoder.classes_)}

    item_totals = df.groupby('item_name')['total_quantity'].sum()
    class_threshold_1 = float(item_totals.quantile(0.33))
    class_threshold_2 = float(item_totals.quantile(0.66))

    return {
        'item_mapping': item_mapping,
        'type_mapping': type_mapping,
        'class_mapping': class_mapping,
        'class_threshold_1': class_threshold_1,
        'class_threshold_2': class_threshold_2,
        'feature_columns': FEATURE_COLUMNS,
    }


def load_model():
    """Loads the Random Forest model using joblib for fast unpickling."""
    with warnings.catch_warnings():
        warnings.simplefilter('ignore')
        return joblib.load(MODEL_PATH)


def encode_value(mapping: dict[str, int], value: str) -> int:
    """Converts a string (like 'item name') to its numeric ID using the mapping dict."""
    normalized = normalize_text(value)
    return int(mapping.get(normalized, 0))


def classify_item(total_quantity: float, thresholds: dict, class_mapping: dict[str, int]) -> tuple[str, int]:
    """Categorizes an item based on its historical volume into Frequent, Moderate, or Rare."""
    if total_quantity >= thresholds['high']:
        label = 'frequent'
    elif total_quantity >= thresholds['medium']:
        label = 'moderate'
    else:
        label = 'rare'

    return label, encode_value(class_mapping, label)


def make_feature_row(
    *,
    item_encoded: int,
    type_encoded: int,
    class_encoded: int,
    timestamp: pd.Timestamp,
    recent_quantities: list[float],
    recent_request_counts: list[float],
    recent_dept_counts: list[float],
) -> dict:
    """
    Assembles a single row of data for the AI model. 
    It calculates time-based features (month/quarter/sine/cosine) and 
    historical statistics (lags and rolling means) from the item's history.
    """
    month = int(timestamp.month)
    lag_1 = float(recent_quantities[-1]) if len(recent_quantities) >= 1 else 0.0
    lag_2 = float(recent_quantities[-2]) if len(recent_quantities) >= 2 else 0.0
    lag_3 = float(recent_quantities[-3]) if len(recent_quantities) >= 3 else 0.0
    previous_quantities = recent_quantities[-3:]
    previous_six = recent_quantities[-6:]
    previous_request_counts = recent_request_counts[-3:]
    previous_dept_counts = recent_dept_counts[-3:]

    return {
        'item_encoded': item_encoded,
        'type_encoded': type_encoded,
        'class_encoded': class_encoded,
        'month': month,
        'quarter': int((month - 1) // 3 + 1),
        'month_sin': float(np.sin(2 * np.pi * month / 12)),
        'month_cos': float(np.cos(2 * np.pi * month / 12)),
        'request_count': int(round(float(np.mean(previous_request_counts)))) if previous_request_counts else 0,
        'dept_count': int(round(float(np.mean(previous_dept_counts)))) if previous_dept_counts else 0,
        'lag_1': lag_1,
        'lag_2': lag_2,
        'lag_3': lag_3,
        'rolling_mean_3': float(np.mean(previous_quantities)) if previous_quantities else 0.0,
        'rolling_mean_6': float(np.mean(previous_six)) if previous_six else 0.0,
        'wet_season': wet_season(month),
    }


def build_item_histories(payload: dict) -> list[dict]:
    """
    The main logic core.
    1. Parses the input payload (items + usage logs).
    2. Organizes logs into monthly aggregates per item.
    3. Loops through each item to generate forecasts for the specified horizon (e.g., 2 months).
    4. For multi-month forecasts, it uses the previous month's prediction as a 'lag' for the next month.
    """
    items = payload.get('items') or []
    usage_logs = payload.get('usage_logs') or []
    current_month = pd.Timestamp.now().to_period('M').to_timestamp()

    # Step 1: Create a lookup for items to easily access their names and stock levels.
    item_lookup: dict[str, dict] = {}
    for item in items:
        item_id = str(item.get('id') or item.get('item_id') or '').strip()
        if not item_id:
            continue
        item_lookup[item_id] = {
            'item_id': item_id,
            'item_name': normalize_text(item.get('item_name')),
            'type': normalize_text(item.get('category') or item.get('type')),
            'current_stock': max(0, int(float(item.get('current_stock') or item.get('quantity') or 0))),
        }

    # Step 2: Group historical usage logs by item.
    grouped_rows: dict[str, list[dict]] = defaultdict(list)
    usage_months: list[pd.Timestamp] = []
    for log in usage_logs:
        item_id = str(log.get('item_id') or '').strip()
        if not item_id:
            continue

        item_meta = item_lookup.get(item_id, {})
        item_name = normalize_text(log.get('item_name') or item_meta.get('item_name'))
        item_type = normalize_text(log.get('type') or log.get('category') or item_meta.get('type'))
        if not item_name or not item_type:
            continue

        usage_month = parse_month_start(log.get('usage_date'))
        usage_months.append(usage_month)
        quantity_used = max(0.0, float(log.get('quantity_used') or 0))
        department = normalize_text(log.get('department'))

        grouped_rows[item_id].append({
            'item_id': item_id,
            'item_name': item_name,
            'type': item_type,
            'usage_month': usage_month,
            'quantity_used': quantity_used,
            'department': department,
        })

    results: list[dict] = []
    reference_month = max(max(usage_months), current_month) if usage_months else current_month
    thresholds = {
        'medium': METADATA['class_threshold_1'],
        'high': METADATA['class_threshold_2'],
    }

    # Step 3: Iterate through each item and generate the forecast.
    for item_id, item_meta in item_lookup.items():
        rows = grouped_rows.get(item_id)
        # If no history exists, create dummy zero-usage rows so the model has a baseline.
        if not rows:
            rows = [{
                'item_id': item_id,
                'item_name': item_meta.get('item_name', ''),
                'type': item_meta.get('type', ''),
                'usage_month': month,
                'quantity_used': 0.0,
                'department': '',
            } for month in pd.date_range(end=reference_month, periods=6, freq='MS')]

        frame = pd.DataFrame(rows)
        if frame.empty:
            continue

        # Aggregate data into monthly totals.
        aggregated = (
            frame.groupby(['usage_month', 'item_name', 'type'], as_index=False)
            .agg(
                total_quantity=('quantity_used', 'sum'),
                request_count=('quantity_used', 'size'),
                dept_count=('department', lambda series: len({value for value in series.astype(str).str.strip().str.lower() if value and value not in {'nan', 'none'}})),
            )
            .sort_values('usage_month')
        )

        item_name = aggregated.iloc[0]['item_name']
        item_type = aggregated.iloc[0]['type']

        # Fill in missing months with zero usage to ensure correct 'lag' calculations.
        monthly_index = pd.date_range(
            start=aggregated['usage_month'].min(),
            end=aggregated['usage_month'].max(),
            freq='MS',
        )

        aggregated = aggregated.set_index('usage_month').reindex(monthly_index)
        aggregated['item_name'] = item_name
        aggregated['type'] = item_type
        aggregated['total_quantity'] = aggregated['total_quantity'].fillna(0.0)
        aggregated['request_count'] = aggregated['request_count'].fillna(0.0)
        aggregated['dept_count'] = aggregated['dept_count'].fillna(0.0)
        aggregated = aggregated.reset_index().rename(columns={'index': 'usage_month'})

        # Extract history lists for feature engineering.
        history_quantities = [float(value) for value in aggregated['total_quantity'].tolist()]
        history_request_counts = [float(value) for value in aggregated['request_count'].tolist()]
        history_dept_counts = [float(value) for value in aggregated['dept_count'].tolist()]
        total_quantity = float(sum(history_quantities))

        # Encode categorical values for the AI.
        class_label, class_encoded = classify_item(total_quantity, thresholds, METADATA['class_mapping'])
        item_encoded = encode_value(METADATA['item_mapping'], item_name)
        type_encoded = encode_value(METADATA['type_mapping'], item_type)

        anchor_month = current_month
        if pd.isna(anchor_month):
            continue

        current_stock = item_lookup.get(item_id, {}).get('current_stock', 0)

        # Step 4: Generate predictions month-by-month.
        for step in range(1, int(payload.get('horizon_months') or 2) + 1):
            forecast_month = (anchor_month + pd.DateOffset(months=step)).to_period('M').to_timestamp()
            # Build the feature row for this specific month.
            feature_row = make_feature_row(
                item_encoded=item_encoded,
                type_encoded=type_encoded,
                class_encoded=class_encoded,
                timestamp=forecast_month,
                recent_quantities=history_quantities,
                recent_request_counts=history_request_counts,
                recent_dept_counts=history_dept_counts,
            )

            # Predict!
            features = pd.DataFrame([feature_row], columns=METADATA.get('feature_columns') or FEATURE_COLUMNS)
            predicted_value = float(MODEL.predict(features)[0])
            # Round up because you can't buy half an item.
            predicted_quantity = int(math.ceil(max(0.0, predicted_value)))

            results.append({
                'item_id': item_id,
                'item_name': item_name,
                'type': item_type,
                'forecast_month': month_key(forecast_month),
                'predicted_quantity': predicted_quantity,
                'current_stock': current_stock,
                'demand_class': class_label,
            })

            # Update history with the prediction to forecast the NEXT month.
            history_quantities.append(float(predicted_quantity))
            history_request_counts.append(float(feature_row['request_count']))
            history_dept_counts.append(float(feature_row['dept_count']))

    return results


def main() -> int:
    """Main entry point. Reads JSON from Node.js stdin, runs prediction, and writes JSON to stdout."""
    global MODEL, METADATA
    MODEL = load_model()
    METADATA = load_training_metadata()

    raw_input = sys.stdin.read().strip() or '{}'
    payload = json.loads(raw_input)

    if not isinstance(payload, dict):
        raise ValueError('Input payload must be a JSON object')

    predictions = build_item_histories(payload)
    output = {
        'model': 'random_forest_model.pkl',
        'horizon_months': int(payload.get('horizon_months') or 2),
        'predictions': predictions,
    }
    # Write the results back as JSON for Node.js to read.
    sys.stdout.write(json.dumps(output, ensure_ascii=True))
    return 0


if __name__ == '__main__':
    try:
        raise SystemExit(main())
    except Exception as exc:  # surfaced to Node caller via stderr
        sys.stderr.write(f'{exc}\n')
        raise SystemExit(1)
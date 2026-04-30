from __future__ import annotations

import json
import os
import joblib
import pickle
import sys
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import Request, urlopen

import numpy as np
import pandas as pd
from sklearn.ensemble import RandomForestRegressor

# --- CONFIGURATION ---
# Define storage paths for the model and training data assets.
ROOT = Path(__file__).resolve().parent
MODEL_PATH = ROOT / 'random_forest_model.pkl'
TRAINING_DATA_PATH = ROOT / 'final_preprocessed_data.csv'
METADATA_PATH = ROOT / 'model_metadata.json'

# List of input features the model will learn from.
# These match the columns generated in build_training_frame.
FEATURE_COLUMNS = [
    'item_encoded',   # Numeric ID for item name
    'type_encoded',   # Numeric ID for category/type
    'class_encoded',  # Numeric ID for demand class (frequent/moderate/rare)
    'month',          # Month index (1-12)
    'quarter',        # Quarter index (1-4)
    'month_sin',      # Cyclic month encoding
    'month_cos',      # Cyclic month encoding
    'request_count',  # Average number of requests
    'dept_count',     # Average unique departments
    'lag_1',          # Previous month quantity
    'lag_2',          # 2 months ago quantity
    'lag_3',          # 3 months ago quantity
    'rolling_mean_3', # 3rd month moving average
    'rolling_mean_6', # 6th month moving average
    'wet_season',     # Seasonal peak indicator
]


def normalize_text(value: object) -> str:
    """Standardizes string values for reliable data grouping and matching."""
    return str(value or '').strip().lower()


def wet_season(month: int) -> int:
    """Hard-coded seasonal logic based on typical peak usage months."""
    return 1 if month in [5, 6, 7, 10, 11] else 0


def fetch_approved_requests() -> list[dict]:
    """
    PURPOSE: Downloads historical usage data from the Supabase database.
    It iterates through the 'approved_requests' table using pagination to 
    get ALL historical data needed for training.
    """
    supabase_url = os.getenv('SUPABASE_URL', '').strip().rstrip('/')
    supabase_key = (
        os.getenv('SUPABASE_SERVICE_ROLE_KEY', '').strip()
        or os.getenv('SUPABASE_ANON_KEY', '').strip()
    )

    if not supabase_url or not supabase_key:
        raise RuntimeError('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY/SUPABASE_ANON_KEY')

    base_url = f"{supabase_url}/rest/v1/approved_requests"
    headers = {
        'apikey': supabase_key,
        'Authorization': f'Bearer {supabase_key}',
        'Accept': 'application/json',
    }

    rows: list[dict] = []
    offset = 0
    page_size = 1000

    # Fetch data in batches until no more rows are returned.
    while True:
        query = urlencode({
            'select': 'item_name,type,quantity,department,approved_date,status',
            'status': 'eq.Approved',
            'order': 'approved_date.asc',
            'limit': str(page_size),
            'offset': str(offset),
        })
        req = Request(f"{base_url}?{query}", headers=headers, method='GET')
        with urlopen(req, timeout=60) as response:
            payload = json.loads(response.read().decode('utf-8'))

        if not isinstance(payload, list) or len(payload) == 0:
            break

        rows.extend(payload)
        if len(payload) < page_size:
            break
        offset += page_size

    return rows


def build_training_frame(rows: list[dict]) -> pd.DataFrame:
    """
    PURPOSE: Transforms raw database rows into a structured training dataset.
    1. Cleans and formats raw data (dates, quantities).
    2. Groups data into monthly totals per item.
    3. Calculates 'Demand Classes' (Frequent/Moderate/Rare) based on quantiles.
    4. Generates Lag features (previous months) and Rolling Means.
    5. Encodes categorical text into numeric IDs (Label Encoding).
    """
    if not rows:
        raise RuntimeError('No approved request rows found to train the model')

    frame = pd.DataFrame(rows)
    frame['item_name'] = frame['item_name'].map(normalize_text)
    frame['type'] = frame['type'].map(normalize_text)
    frame['department'] = frame['department'].map(normalize_text)
    frame['quantity'] = pd.to_numeric(frame['quantity'], errors='coerce').fillna(0.0)
    frame['quantity'] = frame['quantity'].clip(lower=0.0)

    # Convert approved_date string to datetime object.
    frame['approved_date'] = pd.to_datetime(frame['approved_date'], errors='coerce')
    frame = frame.dropna(subset=['approved_date'])
    frame['usage_month'] = frame['approved_date'].dt.to_period('M').dt.to_timestamp()

    frame = frame[(frame['item_name'] != '') & (frame['type'] != '')]
    if frame.empty:
        raise RuntimeError('Approved request rows are missing item_name/type data')

    # Aggregate by month, item, and category.
    monthly = (
        frame.groupby(['item_name', 'type', 'usage_month'], as_index=False)
        .agg(
            total_quantity=('quantity', 'sum'),
            request_count=('quantity', 'size'),
            dept_count=('department', lambda s: len({v for v in s if v and v not in {'nan', 'none'}})),
        )
        .sort_values(['item_name', 'type', 'usage_month'])
    )

    # Classification logic: decide if an item is 'frequent' based on its total usage.
    item_totals = monthly.groupby('item_name')['total_quantity'].sum()
    threshold_1 = float(item_totals.quantile(0.33))
    threshold_2 = float(item_totals.quantile(0.66))

    def classify(total: float) -> str:
        if total >= threshold_2: return 'frequent'
        if total >= threshold_1: return 'moderate'
        return 'rare'

    item_class = item_totals.apply(classify).to_dict()

    # Create mappings for categorical encoding.
    item_classes = sorted(monthly['item_name'].unique().tolist())
    type_classes = sorted(monthly['type'].unique().tolist())
    class_classes = ['frequent', 'moderate', 'rare']

    item_mapping = {name: idx for idx, name in enumerate(item_classes)}
    type_mapping = {name: idx for idx, name in enumerate(type_classes)}
    class_mapping = {name: idx for idx, name in enumerate(class_classes)}

    monthly_rows: list[dict] = []
    # Time-series feature engineering per item.
    for (item_name, item_type), group in monthly.groupby(['item_name', 'type']):
        group = group.sort_values('usage_month')
        # Reindex to fill gaps in months with 0s.
        monthly_index = pd.date_range(
            start=group['usage_month'].min(),
            end=group['usage_month'].max(),
            freq='MS',
        )

        group = group.set_index('usage_month').reindex(monthly_index)
        group['item_name'] = item_name
        group['type'] = item_type
        group['total_quantity'] = group['total_quantity'].fillna(0.0)
        group['request_count'] = group['request_count'].fillna(0.0)
        group['dept_count'] = group['dept_count'].fillna(0.0)
        group = group.reset_index().rename(columns={'index': 'usage_month'})

        # Categorical and Time Features.
        class_label = item_class.get(item_name, 'rare')
        group['item_encoded'] = item_mapping.get(item_name, 0)
        group['type_encoded'] = type_mapping.get(item_type, 0)
        group['class_encoded'] = class_mapping.get(class_label, 0)
        group['month'] = group['usage_month'].dt.month.astype(int)
        group['quarter'] = ((group['month'] - 1) // 3 + 1).astype(int)
        group['month_sin'] = np.sin(2 * np.pi * group['month'] / 12)
        group['month_cos'] = np.cos(2 * np.pi * group['month'] / 12)

        # Lag and Rolling window features (Crucial for time-series forecasting).
        q = group['total_quantity'].astype(float)
        group['lag_1'] = q.shift(1).fillna(0.0)
        group['lag_2'] = q.shift(2).fillna(0.0)
        group['lag_3'] = q.shift(3).fillna(0.0)
        group['rolling_mean_3'] = q.rolling(window=3, min_periods=1).mean().shift(1).fillna(0.0)
        group['rolling_mean_6'] = q.rolling(window=6, min_periods=1).mean().shift(1).fillna(0.0)
        
        # Smooth request and dept counts.
        group['request_count'] = group['request_count'].rolling(window=3, min_periods=1).mean().shift(1).fillna(0.0).round().astype(int)
        group['dept_count'] = group['dept_count'].rolling(window=3, min_periods=1).mean().shift(1).fillna(0.0).round().astype(int)
        
        group['wet_season'] = group['month'].map(wet_season).astype(int)
        group['demand_class'] = class_label

        monthly_rows.append(group)

    # Combine all items back into one large dataframe.
    training = pd.concat(monthly_rows, ignore_index=True)
    training = training[['item_name', 'type', 'usage_month', 'total_quantity', 'demand_class', *FEATURE_COLUMNS]]

    # Save the mappings so the prediction script knows what 'item ID 5' means later.
    metadata = {
        'feature_columns': FEATURE_COLUMNS,
        'item_mapping': item_mapping,
        'type_mapping': type_mapping,
        'class_mapping': class_mapping,
        'class_threshold_1': threshold_1,
        'class_threshold_2': threshold_2,
    }
    return training, metadata


def train_and_save(training: pd.DataFrame, metadata: dict) -> dict:
    """
    PURPOSE: Trains the Random Forest model and saves all assets.
    1. Separates features (X) from the target quantity (y).
    2. Initializes and fits the RandomForestRegressor.
    3. Saves the model (.pkl), cleaned dataset (.csv), and encoding metadata (.json).
    """
    X = training[FEATURE_COLUMNS]
    y = training['total_quantity'].astype(float)

    # Using Random Forest: Good for non-linear relationships and less prone to overfitting than deep trees.
    model = RandomForestRegressor(
        n_estimators=300, # Number of trees in the forest.
        max_depth=6,      # Prevents the model from becoming too complex (overfitting).
        random_state=42,  # Ensures the results are identical every time you run it.
        n_jobs=4,         # Uses 4 CPU cores for faster training.
    )
    model.fit(X, y)

    # Save the binary model using joblib.
    joblib.dump(model, MODEL_PATH)

    # Save the processed data for audit/debugging purposes.
    training.to_csv(TRAINING_DATA_PATH, index=False)

    # Save the JSON metadata needed for the prediction script.
    with METADATA_PATH.open('w', encoding='utf-8') as handle:
        json.dump(metadata, handle, ensure_ascii=True, indent=2)

    return {
        'rows': int(len(training)),
        'items': int(training['item_name'].nunique()),
        'output_model': str(MODEL_PATH.name),
        'output_dataset': str(TRAINING_DATA_PATH.name),
        'output_metadata': str(METADATA_PATH.name),
    }


def main() -> int:
    """
    PURPOSE: Execution entry point. 
    Downloads data -> Preprocesses -> Trains -> Saves results.
    Returns a JSON summary to the Node.js caller.
    """
    rows = fetch_approved_requests()
    training, metadata = build_training_frame(rows)
    result = train_and_save(training, metadata)
    sys.stdout.write(json.dumps(result, ensure_ascii=True))
    return 0


if __name__ == '__main__':
    try:
        raise SystemExit(main())
    except Exception as exc:
        sys.stderr.write(f'{exc}\n')
        raise SystemExit(1)

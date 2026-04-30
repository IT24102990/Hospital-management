import sys
import os
from flask import Flask, request, jsonify
from flask_cors import CORS

# Ensure the 'AI' directory is in sys.path so 'utils' can be imported
current_dir = os.path.dirname(os.path.abspath(__file__))
if current_dir not in sys.path:
    sys.path.insert(0, current_dir)

# Attempt to import utilities and their heavy deps. If they fail, expose helpful error responses.
AI_READY = True
IMPORT_ERROR_MSG = None
try:
    # Try relative import first (works when run from project root)
    from utils import decode_image, check_human_presence, verify_faces
except Exception:
    try:
        from AI.utils import decode_image, check_human_presence, verify_faces
    except Exception:
        try:
            from utils import decode_image, check_human_presence, verify_faces
        except Exception as e:
            AI_READY = False
            IMPORT_ERROR_MSG = str(e)

app = Flask(__name__)

# Optional: limit request body to ~10 MB to avoid huge payloads
app.config["MAX_CONTENT_LENGTH"] = 10 * 1024 * 1024

# Allow all origins while developing. Tighten in production.
CORS(app, resources={r"/*": {"origins": "*"}})


# ---------- Convenience routes for browser testing ----------
@app.get("/")
def home():
    """
    Health/status endpoint so visiting http://127.0.0.1:8000/ works.
    """
    return jsonify({
        "status": "ok",
        "service": "AI backend running",
        "endpoints": [
            "GET  /__routes__",
            "GET  /check-human    (usage message)",
            "POST /check-human    { image: <base64> }",
            "GET  /verify-face    (usage message)",
            "POST /verify-face    { live_image: <base64>, stored_image: <base64> }"
        ]
    }), 200


@app.get("/__routes__")
def list_routes():
    """
    Lists all registered routes and their allowed methods.
    """
    routes = []
    for rule in app.url_map.iter_rules():
        if rule.endpoint != 'static':
            routes.append({
                "rule": str(rule),
                "endpoint": rule.endpoint,
                "methods": sorted(m for m in (rule.methods or []) if m not in ["HEAD", "OPTIONS"])
            })
    return jsonify(routes), 200
# -----------------------------------------------------------


@app.route('/check-human', methods=['GET', 'POST'])
def check_human():
    """
    GET  -> returns usage info (so browser doesn't show 405)
    POST -> expects JSON: { "image": "<base64>" }
            returns: { "is_human": true/false }
    """
    if request.method == 'GET':
        return jsonify({
            "usage": "POST JSON with { \"image\": \"<base64>\" } to check for a human face."
        }), 200

    # POST
    data = request.get_json(silent=True)
    if not data or 'image' not in data:
        return jsonify({"error": "No image provided. Expect JSON: { \"image\": \"<base64>\" }"}), 400

    if not AI_READY:
        return jsonify({"error": "AI service unavailable: import error", "details": IMPORT_ERROR_MSG}), 503

    img = decode_image(data['image'])
    if img is None:
        return jsonify({"error": "Invalid or undecodable image data."}), 400

    is_human = check_human_presence(img)
    print(f"[ROUTE /check-human] Result: {is_human}")
    return jsonify({"is_human": bool(is_human)}), 200


@app.route('/verify-face', methods=['GET', 'POST'])
def verify_face():
    """
    GET  -> returns usage info (so browser doesn't show 405)
    POST -> expects JSON:
            { "live_image": "<base64>", "stored_image": "<base64>" }
            returns: { "match": true/false }
    """
    if request.method == 'GET':
        return jsonify({
            "usage": "POST JSON with { \"live_image\": \"<base64>\", \"stored_image\": \"<base64>\" } to compare faces."
        }), 200

    # POST
    data = request.get_json(silent=True)
    if not data or 'live_image' not in data or 'stored_image' not in data:
        return jsonify({"error": "Missing images. Expect JSON: { \"live_image\": \"<base64>\", \"stored_image\": \"<base64>\" }"}), 400

    if not AI_READY:
        return jsonify({"error": "AI service unavailable: import error", "details": IMPORT_ERROR_MSG}), 503

    img_live = decode_image(data['live_image'])
    img_stored = decode_image(data['stored_image'])

    if img_live is None or img_stored is None:
        return jsonify({"error": "One or both images could not be decoded."}), 400

    # Optional: allow custom tolerance via query param (?tolerance=0.40)
    try:
        # Default to 0.4 for DeepFace (VGG-Face + Cosine distance)
        tolerance = float(request.args.get("tolerance", 0.40))
    except Exception:
        tolerance = 0.40

    match = verify_faces(img_live, img_stored, tolerance=tolerance)

    # verify_faces always returns a dict now
    if match is None:
        return jsonify({"error": "Facial analysis failed (internal error)"}), 500

    if isinstance(match, dict):
        print(f"[ROUTE /verify-face] match={match.get('match')} dist={match.get('distance')} thresh={match.get('threshold')}")
        return jsonify(match), 200

    return jsonify({"match": bool(match)}), 200


if __name__ == '__main__':
    # host="0.0.0.0" allows access from your phone/LAN (use your PC's IP)
    if not AI_READY:
        print("AI backend failed to start due to import error:", IMPORT_ERROR_MSG)
        print("Ensure required packages are installed (pip install deepface tf-keras). first run will download model weights.")
        sys.exit(1)
    app.run(host="0.0.0.0", port=8000, debug=True)
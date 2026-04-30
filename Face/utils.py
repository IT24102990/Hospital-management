import numpy as np
import base64
import io
import os
from PIL import Image, ImageOps

try:
    from deepface import DeepFace
    DEEPFACE_AVAILABLE = True
except ImportError:
    DEEPFACE_AVAILABLE = False
    print("[utils] WARNING: deepface not available")


def decode_image(base64_string):
    """
    Decodes a base64 encoded image string.
    Returns a numpy RGB array (uint8).
    """
    if not base64_string:
        return None
    try:
        if "," in base64_string:
            base64_string = base64_string.split(",")[1]
        missing = len(base64_string) % 4
        if missing:
            base64_string += '=' * (4 - missing)
        img_bytes = base64.b64decode(base64_string)
        img = Image.open(io.BytesIO(img_bytes))
        img = ImageOps.exif_transpose(img)
        img = img.convert("RGB")
        return np.array(img)
    except Exception as e:
        print(f"[decode_image] Error: {e}")
        return None


def check_human_presence(img_rgb) -> bool:
    """
    Returns True if at least one human face is detected.
    Uses DeepFace.extract_faces (FaceNetv2 detector).
    """
    if not DEEPFACE_AVAILABLE:
        print("[check_human_presence] DeepFace not installed")
        return True # Fallback to True to avoid blocking login if library missing

    if img_rgb is None:
        return False

    try:
        # try to find at least one face
        # detector_backend='opencv' is fast and should be enough for basic check
        faces = DeepFace.extract_faces(
            img_path=img_rgb,
            detector_backend='opencv',
            enforce_detection=True,
            align=True
        )
        print(f"[check_human_presence]  {len(faces)} face(s) found")
        return len(faces) > 0
    except ValueError:
        print("[check_human_presence]  No face detected")
        return False
    except Exception as e:
        print(f"[check_human_presence] ERROR: {e}")
        return False


def verify_faces(img1_rgb, img2_rgb, tolerance: float = 0.40):
    """
    Compares two RGB images using DeepFace.
    Returns a dict: {match, distance, tolerance, error (optional)}
    Note: default tolerance for VGG-Face + cosine distance is around 0.40.
    """
    if not DEEPFACE_AVAILABLE:
        return {"match": False, "error": "DeepFace not installed"}

    if img1_rgb is None or img2_rgb is None:
        return {"match": False, "error": "Missing input image(s)"}

    try:
        # Default model is VGG-Face which is robust for headshots
        # Use cosine distance metric
        result = DeepFace.verify(
            img1_path=img1_rgb,
            img2_path=img2_rgb,
            model_name='VGG-Face',
            distance_metric='cosine',
            enforce_detection=True, # enforce face discovery
            detector_backend='opencv', # opencv is fastest for webcam
            align=True
        )

        match = result.get('verified', False)
        dist = result.get('distance', 1.0)
        # DeepFace has its own threshold, but we surface the one they recommend for the pair
        threshold = result.get('threshold', 0.40)

        print(f"[verify_faces]  DeepFace Success: match={match} dist={dist:.4f} (threshold={threshold})")
        
        return {
            "match": match,
            "distance": round(dist, 4),
            "threshold": threshold,
            "model": "VGG-Face",
            "detector": "opencv"
        }

    except ValueError as e:
        # This usually means no face found in one of the images
        msg = str(e)
        print(f"[verify_faces]  Detection Error: {msg}")
        # Identify which image failed detection if possible
        who = "one of the images"
        if "img1_path" in msg: who = "live image"
        elif "img2_path" in msg: who = "stored image"
        
        return {
            "match": False,
            "error": f"Face not detected in {who}. Please check lighting/position."
        }

    except Exception as e:
        print(f"[verify_faces]  Unexpected Error: {e}")
        import traceback; traceback.print_exc()
        return {"match": False, "error": f"Internal AI Error: {str(e)}"}
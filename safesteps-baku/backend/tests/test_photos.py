"""Detectors on a drawn scene are not meaningful, so these tests cover geometry and failure modes. People and cars are tested in the browser suite."""
import io

import numpy as np
import pytest
from PIL import Image

from app import photos


def test_models_load_and_run():
    im = np.full((480, 640, 3), 127, np.uint8)
    assert photos.people_and_vehicles(im) == [] and photos.faces(im) == [] and isinstance(photos.plates(im), list)


def test_covers_are_generous():
    x, y, w, h = photos.cover(("face", 100, 100, 50, 60))
    assert x < 100 and y < 100 and x + w > 150 and y + h > 160
    x, y, w, h = photos.cover(("vehicle", 0, 0, 200, 100))
    assert y < 50 and y + h >= 100


def test_large_pictures_shrink():
    b = io.BytesIO(); Image.new("RGB", (4000, 3000), "white").save(b, "PNG")
    out, n = photos.clean(b.getvalue())
    assert max(Image.open(io.BytesIO(out)).size) == photos.MAX_SIDE


def test_oversized_upload():
    with pytest.raises(photos.PhotoError):
        photos.clean(b"0" * (photos.MAX_BYTES + 1))

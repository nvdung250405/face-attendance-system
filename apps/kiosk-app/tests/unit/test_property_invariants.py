"""Property-based invariant tests using Hypothesis for GalleryCacheManager and CooldownTracker."""

import math

import numpy as np
from hypothesis import given, settings
from hypothesis import strategies as st
from hypothesis.extra.numpy import arrays

from core.cooldown.cooldown_tracker import CooldownTracker
from core.vision.gallery_matcher import GalleryCacheManager

VECTOR_DIM = 512
FLOAT32_TOL = 1e-5


def _nonzero_512d_vectors() -> st.SearchStrategy[np.ndarray]:
    """Generate finite 512D float32 vectors with stable non-trivial L2 norm."""
    return arrays(
        dtype=np.float32,
        shape=(VECTOR_DIM,),
        elements=st.floats(
            min_value=-10.0,
            max_value=10.0,
            allow_nan=False,
            allow_infinity=False,
            width=32,
        ),
    ).filter(lambda v: float(np.linalg.norm(v)) > 0.1)


@st.composite
def _orthogonal_pair(draw: st.DrawFn) -> tuple[np.ndarray, np.ndarray]:
    """Generate a pair of approximately orthogonal non-zero 512D float32 vectors."""
    u = draw(_nonzero_512d_vectors()).astype(np.float64)
    u = u / np.linalg.norm(u)
    w = draw(_nonzero_512d_vectors()).astype(np.float64)
    w_perp = w - np.dot(w, u) * u
    norm_perp = float(np.linalg.norm(w_perp))
    if norm_perp < 0.05:
        basis = np.zeros(VECTOR_DIM, dtype=np.float64)
        basis[int(np.argmin(np.abs(u)))] = 1.0
        w_perp = basis - np.dot(basis, u) * u
        norm_perp = float(np.linalg.norm(w_perp))
    v = w_perp / norm_perp
    return (u.astype(np.float32), v.astype(np.float32))


# ============================================================================
# 1. GalleryCacheManager (GalleryMatcher) Cosine Similarity Invariants
# ============================================================================


@settings(max_examples=100, deadline=None)
@given(u=_nonzero_512d_vectors(), v=_nonzero_512d_vectors())
def test_gallery_cosine_similarity_symmetry_and_bounds(u: np.ndarray, v: np.ndarray) -> None:
    """Cosine similarity is symmetric and bounded within [-1, 1] (up to float32 tolerance)."""
    matcher_uv = GalleryCacheManager(default_threshold=0.65)
    matcher_uv.load_gallery([(1, u)])
    _, score_uv = matcher_uv.match(v)

    matcher_vu = GalleryCacheManager(default_threshold=0.65)
    matcher_vu.load_gallery([(2, v)])
    _, score_vu = matcher_vu.match(u)

    assert math.isfinite(score_uv)
    assert math.isfinite(score_vu)
    assert -1.0 - FLOAT32_TOL <= score_uv <= 1.0 + FLOAT32_TOL
    assert -1.0 - FLOAT32_TOL <= score_vu <= 1.0 + FLOAT32_TOL
    assert math.isclose(score_uv, score_vu, abs_tol=FLOAT32_TOL)


@settings(max_examples=100, deadline=None)
@given(
    u=_nonzero_512d_vectors(),
    emp_id=st.integers(min_value=1, max_value=100_000),
    threshold=st.floats(min_value=0.01, max_value=0.99, allow_nan=False, allow_infinity=False),
)
def test_gallery_self_match_always_exceeds_threshold(
    u: np.ndarray, emp_id: int, threshold: float
) -> None:
    """A non-zero vector always matches itself with similarity ~1.0 >= any threshold in (0, 1)."""
    matcher = GalleryCacheManager(default_threshold=threshold)
    matcher.load_gallery([(emp_id, u)])

    matched_id, score = matcher.match(u)

    assert matched_id == emp_id
    assert score >= threshold
    assert math.isclose(score, 1.0, abs_tol=FLOAT32_TOL)


@settings(max_examples=100, deadline=None)
@given(
    pair=_orthogonal_pair(),
    threshold=st.floats(min_value=0.05, max_value=0.99, allow_nan=False, allow_infinity=False),
)
def test_gallery_orthogonal_and_opposite_vectors_never_exceed_positive_threshold(
    pair: tuple[np.ndarray, np.ndarray], threshold: float
) -> None:
    """Orthogonal (~0) and opposite (~-1) vectors never match under a positive threshold."""
    u, u_orth = pair
    matcher = GalleryCacheManager(default_threshold=threshold)
    matcher.load_gallery([(1, u)])

    orth_id, orth_score = matcher.match(u_orth)
    assert orth_id is None
    assert orth_score < threshold
    assert abs(orth_score) < 1e-3

    opp_id, opp_score = matcher.match(-u)
    assert opp_id is None
    assert opp_score < threshold
    assert math.isclose(opp_score, -1.0, abs_tol=FLOAT32_TOL)


@settings(max_examples=100, deadline=None)
@given(
    u=_nonzero_512d_vectors(),
    v=_nonzero_512d_vectors(),
    alpha=st.floats(min_value=1e-2, max_value=1e4, allow_nan=False, allow_infinity=False),
    beta=st.floats(min_value=1e-2, max_value=1e4, allow_nan=False, allow_infinity=False),
)
def test_gallery_l2_normalization_invariance_under_positive_scaling(
    u: np.ndarray, v: np.ndarray, alpha: float, beta: float
) -> None:
    """Positive scalar scaling of gallery or query vectors preserves cosine similarity."""
    matcher_base = GalleryCacheManager(default_threshold=0.65)
    matcher_base.load_gallery([(1, u)])
    _, base_score = matcher_base.match(v)

    scaled_u = (u * np.float32(alpha)).astype(np.float32)
    scaled_v = (v * np.float32(beta)).astype(np.float32)
    if (
        not np.all(np.isfinite(scaled_u))
        or not np.all(np.isfinite(scaled_v))
        or float(np.linalg.norm(scaled_u)) <= 1e-5
        or float(np.linalg.norm(scaled_v)) <= 1e-5
    ):
        return

    matcher_scaled = GalleryCacheManager(default_threshold=0.65)
    matcher_scaled.load_gallery([(1, scaled_u)])
    _, scaled_score = matcher_scaled.match(scaled_v)

    assert math.isclose(base_score, scaled_score, abs_tol=1e-4)


# ============================================================================
# 2. CooldownTracker Window & Isolation Invariants
# ============================================================================


@settings(max_examples=100, deadline=None)
@given(
    user_a=st.integers(min_value=1, max_value=100_000),
    user_b=st.integers(min_value=1, max_value=100_000),
    cooldown_s=st.integers(min_value=1, max_value=299),
    t0=st.floats(min_value=0.0, max_value=1e8, allow_nan=False, allow_infinity=False),
    elapsed=st.floats(min_value=0.0, max_value=298.9, allow_nan=False, allow_infinity=False),
)
def test_cooldown_isolated_per_user_id(
    user_a: int, user_b: int, cooldown_s: int, t0: float, elapsed: float
) -> None:
    """Recording a punch for user_a does not affect a distinct user_b."""
    if user_a == user_b:
        user_b = user_a + 1

    tracker = CooldownTracker(cooldown_duration=cooldown_s, monotonic_fn=lambda: t0)
    tracker.record_punch(employee_id=user_a, timestamp=t0)

    status_b = tracker.check_cooldown(employee_id=user_b, current_time=t0 + elapsed)
    assert status_b.is_in_cooldown is False
    assert status_b.remaining_seconds == 0
    assert status_b.last_punch_time is None


@settings(max_examples=100, deadline=None)
@given(
    user_id=st.integers(min_value=1, max_value=100_000),
    cooldown_s=st.integers(min_value=1, max_value=299),
    t0=st.floats(min_value=0.0, max_value=1e8, allow_nan=False, allow_infinity=False),
    delta=st.floats(min_value=0.0, max_value=600.0, allow_nan=False, allow_infinity=False),
)
def test_cooldown_blocking_and_expiry_matches_elapsed_window(
    user_id: int, cooldown_s: int, t0: float, delta: float
) -> None:
    """User is blocked iff elapsed < cooldown_seconds, and allowed once elapsed >= cooldown_seconds."""
    tracker = CooldownTracker(cooldown_duration=cooldown_s, monotonic_fn=lambda: t0)
    tracker.record_punch(employee_id=user_id, timestamp=t0)

    now = t0 + delta
    actual_elapsed = now - t0
    status = tracker.check_cooldown(employee_id=user_id, current_time=now)

    if actual_elapsed < cooldown_s:
        assert status.is_in_cooldown is True
        assert 1 <= status.remaining_seconds <= cooldown_s
        assert status.last_punch_time == t0
    else:
        assert status.is_in_cooldown is False
        assert status.remaining_seconds == 0


@settings(max_examples=100, deadline=None)
@given(
    user_id=st.integers(min_value=1, max_value=100_000),
    cooldown_s=st.integers(min_value=1, max_value=299),
    t0=st.one_of(
        st.just(0.0),
        st.just(1e-6),
        st.just(1e9),
        st.floats(min_value=0.0, max_value=1e9, allow_nan=False, allow_infinity=False),
    ),
)
def test_cooldown_boundary_timestamps_do_not_crash(
    user_id: int, cooldown_s: int, t0: float
) -> None:
    """Exact boundary timestamps (0, just before expiry, exact expiry, after expiry) never crash."""
    tracker = CooldownTracker(cooldown_duration=cooldown_s, monotonic_fn=lambda: t0)
    tracker.record_punch(employee_id=user_id, timestamp=t0)

    boundary_times = [
        t0,
        t0 + float(cooldown_s) - 1e-3,
        t0 + float(cooldown_s),
        t0 + float(cooldown_s) + 1e-3,
        t0 + 300.0,
        t0 + 600.0,
    ]
    for ts in boundary_times:
        status = tracker.check_cooldown(employee_id=user_id, current_time=ts)
        assert isinstance(status.is_in_cooldown, bool)
        assert isinstance(status.remaining_seconds, int)
        assert status.remaining_seconds >= 0
        expected_blocked = (ts - t0) < cooldown_s
        assert status.is_in_cooldown is expected_blocked

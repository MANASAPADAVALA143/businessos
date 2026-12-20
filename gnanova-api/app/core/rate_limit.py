from __future__ import annotations

import threading
import time
from collections import deque


class SlidingWindowRateLimiter:
    """
    Lightweight thread-safe sliding-window rate limiter for single-worker APIs.
    For multi-replica production deployments, swap the backing store with Redis.
    """

    def __init__(self, max_buckets: int = 10_000) -> None:
        self._lock = threading.Lock()
        self._buckets: dict[str, deque[float]] = {}
        self._max_buckets = max_buckets
        self._ops = 0

    def _prune_stale(self, cutoff: float) -> None:
        stale_keys = [k for k, q in self._buckets.items() if not q or q[-1] <= cutoff]
        for k in stale_keys:
            self._buckets.pop(k, None)
        if len(self._buckets) > self._max_buckets:
            # Evict oldest buckets if still above cap
            overflow = len(self._buckets) - self._max_buckets
            for k in list(self._buckets.keys())[:overflow]:
                self._buckets.pop(k, None)

    def allow(self, key: str, limit: int, window_seconds: int = 60) -> tuple[bool, int]:
        now = time.monotonic()
        cutoff = now - window_seconds
        with self._lock:
            self._ops += 1
            if self._ops % 250 == 0 or len(self._buckets) > self._max_buckets:
                self._prune_stale(cutoff)
            dq = self._buckets.get(key)
            if dq is None:
                dq = deque()
                self._buckets[key] = dq
            while dq and dq[0] <= cutoff:
                dq.popleft()
            if len(dq) >= limit:
                retry_after = max(1, int(window_seconds - (now - dq[0])))
                return False, retry_after
            dq.append(now)
            return True, 0

    def reset(self) -> None:
        with self._lock:
            self._buckets.clear()


rate_limiter = SlidingWindowRateLimiter()

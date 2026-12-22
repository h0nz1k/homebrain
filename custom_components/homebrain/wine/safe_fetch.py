"""Wine compatibility for the shared bounded product fetcher."""

from ..safe_fetch import LIMITS as LIMITS
from ..safe_fetch import TIMEOUT_S as TIMEOUT_S
from ..safe_fetch import PublicResolver as PublicResolver
from ..safe_fetch import SafeFetcher as _SafeFetcher
from ..safe_fetch import check_public_url as _check_public_url
from ..safe_fetch import create_session as create_session
from ..safe_fetch import is_public_ip as is_public_ip
from .domain import WineError


def check_public_url(url: str) -> str:
    """Validate a URL using wine's existing error contract."""
    return _check_public_url(url, WineError)


class SafeFetcher(_SafeFetcher):
    """Use wine's existing domain errors for network failures."""

    error = WineError

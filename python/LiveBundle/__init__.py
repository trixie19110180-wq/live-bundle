"""Python client for the LiveBundle web API."""

from __future__ import annotations

import json
from typing import Any
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

DEFAULT_API_URL = "https://live-bundle.onrender.com"


class LiveBundleError(Exception):
    """Raised when the LiveBundle API cannot fetch or bundle a URL."""


def fetchBundles(url: str, api_url: str = DEFAULT_API_URL, timeout: int = 60) -> dict[str, list[str]]:
    """Fetch HTML, CSS, and JavaScript URLs for a website.

    Args:
        url: Public website URL to inspect.
        api_url: Base URL of the deployed LiveBundle app.
        timeout: Request timeout in seconds.

    Returns:
        A dictionary with HTML, CSS, and JS URL lists.
    """

    payload = _post_json(f"{api_url.rstrip('/')}/api/bundle", {"url": url}, timeout)
    asset_urls = payload.get("assetUrls") or {}

    return {
        "HTML": _unique_urls([payload.get("finalUrl"), payload.get("bundleUrl")]),
        "CSS": _unique_urls([*(asset_urls.get("stylesheets") or []), *(asset_urls.get("imports") or [])]),
        "JS": _unique_urls(asset_urls.get("scripts") or []),
    }


def _post_json(endpoint: str, body: dict[str, Any], timeout: int) -> dict[str, Any]:
    request = Request(
        endpoint,
        data=json.dumps(body).encode("utf-8"),
        headers={
            "Content-Type": "application/json",
            "Accept": "application/json",
        },
        method="POST",
    )

    try:
        with urlopen(request, timeout=timeout) as response:
            return json.loads(response.read().decode("utf-8"))
    except HTTPError as error:
        message = _read_error_message(error)
        raise LiveBundleError(message) from error
    except URLError as error:
        raise LiveBundleError(f"Could not reach LiveBundle API: {error.reason}") from error
    except TimeoutError as error:
        raise LiveBundleError("LiveBundle API request timed out.") from error
    except json.JSONDecodeError as error:
        raise LiveBundleError("LiveBundle API returned an invalid response.") from error


def _read_error_message(error: HTTPError) -> str:
    try:
        payload = json.loads(error.read().decode("utf-8"))
    except (json.JSONDecodeError, UnicodeDecodeError):
        return f"LiveBundle API returned HTTP {error.code}."

    return payload.get("error") or f"LiveBundle API returned HTTP {error.code}."


def _unique_urls(urls: list[str | None]) -> list[str]:
    seen = set()
    unique = []

    for url in urls:
        if not url or url in seen:
            continue

        seen.add(url)
        unique.append(url)

    return unique


__all__ = ["DEFAULT_API_URL", "LiveBundleError", "fetchBundles"]

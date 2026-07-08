# LiveBundle Python Client

This folder lets Python code call a deployed LiveBundle web app.

## Use Without Installing

From the project root:

```python
import sys

sys.path.append("python")

import LiveBundle

urls = LiveBundle.fetchBundles("https://example.com")
print(urls)
```

## Preferred Import Style

If you want to call `fetchBundles(...)` directly:

```python
import sys

sys.path.append("python")

from LiveBundle import fetchBundles

urls = fetchBundles("https://example.com")
print(urls)
```

Output shape:

```python
{
    "HTML": ["https://example.com/", "https://live-bundle.onrender.com/bundle/..."],
    "CSS": ["https://example.com/styles.css"],
    "JS": ["https://example.com/app.js"]
}
```

## Use Another LiveBundle Server

```python
from LiveBundle import fetchBundles

urls = fetchBundles(
    "https://example.com",
    api_url="http://localhost:3000"
)
```

The client uses only Python's standard library.

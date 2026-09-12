# cacheprobe-cli

Probe HTTP cache headers for a list of URLs. Each request reports the
freshness lifetime, the directive it came from, and the validator the origin
sent.

## Quick start

```sh
node --experimental-strip-types src/cli.ts urls.txt --method HEAD
```

The URL file holds one address per line. Blank lines and lines that start with
`#` are skipped, so a file can carry comments the way an ssh config does:

```text
# edge assets
https://assets.node-cdn.test/app.js
https://assets.node-cdn.test/app.css
```

## Output

```text
URL                                 STATUS  FRESH  SOURCE   AGE  VALIDATOR
https://assets.node-cdn.test/app.js 200     600s   max-age  -    "a1b2c3"
```

## Flags

| Flag | Default | Meaning |
| --- | --- | --- |
| `--method` | `HEAD` | Request method, `HEAD` or `GET` |
| `--timeout` | `8000` | Per-request timeout in milliseconds |
| `--concurrency` | `4` | Maximum in-flight requests |
| `--json` | off | Emit JSON records with a summary block |
| `--fail-on-stale` | off | Exit 3 when a response is already stale |

The positional argument is a path to the URL file, or `-` to read standard
input.

## Exit codes

| Code | Meaning |
| --- | --- |
| `0` | Every probe completed and no stale response was flagged |
| `1` | At least one request failed; the row is marked `ERR` |
| `2` | Bad usage, unreadable file, or an unsupported URL scheme |
| `3` | `--fail-on-stale` was set and a response is stale |

## Freshness

`s-maxage` wins over `max-age`; when neither is present the tool compares
`Expires` with `Date`. A record counts as stale when its `Age` header is greater
than or equal to the computed lifetime.

## Tests

```sh
node --experimental-strip-types --test tests/
```

## Limitations

The tool reports what the origin sends. It does not model a shared cache, send
conditional requests, or follow redirects.

Source: https://github.com/ben4d0/cacheprobe-cli — MIT licensed.

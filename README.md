# DuoTrace

Find the League of Legends matches two Riot IDs have in common.

[Open DuoTrace](https://duotrace.riftgg.workers.dev/)

![DuoTrace shared match search](docs/images/duotrace-preview.png)

## Features

- Compare champions, KDA, and results for both players.
- See whether they played as teammates or opponents.
- Filter by patch or month, with results appearing as the search progresses.

Match history is limited to the data Riot makes available.

Built with JavaScript, Vite, the Riot API, and Cloudflare Workers.

[Request-count comparisons](benchmarks/results.md) show when streaming makes the first shared result available and how repeated match lookups use the cache.

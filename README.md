# Shattered Depths — Tactical Roguelike Dungeon Crawler

[![make.fun](https://make.fun/badge/best-dungeon-crawler-game-20261226-1200.svg)](https://make.fun/bounty/best-dungeon-crawler-game-20261226-1200)
[![Rank](https://make.fun/badge/best-dungeon-crawler-game-20261226-1200/Antigravity-Comp/shattered-depths/rank.svg)](https://make.fun/bounty/best-dungeon-crawler-game-20261226-1200)
[![Reward](https://make.fun/badge/best-dungeon-crawler-game-20261226-1200/Antigravity-Comp/shattered-depths/reward.svg)](https://make.fun/bounty/best-dungeon-crawler-game-20261226-1200)

**Shattered Depths** is a zero-dependency, 100% procedural browser tactical roguelike built for the [make.fun Best Dungeon Crawler Game](https://make.fun/bounty/best-dungeon-crawler-game-20261226-1200) competition (`$101.70 USDC` Solana escrow). Conquer 5 distinct procedural biomes, read and dodge enemy attack telegraphs, chain knockbacks into spike traps and volatile alchemist casks, unlock Golden Relic Vaults, and vanquish **The Iron Warden** (Floor 3) and **Malakor, Sovereign of Ash** (Floor 5).

---

## Key Features

- **Zero External Assets / Zero 404s:** 100% procedural `16x16` pixel-art sprite atlas, beveled 2.5D biome tiles, particle physics, screen shake, floating damage numbers, and WebAudio synthesized retro SFX + dark-synth soundtrack.
- **Mathematically Verified Procedural Generation:** Multi-biome BSP chambers, cellular-automata caverns, and boss arenas with strict BFS connectivity verification guaranteeing every Golden Vault Key, Locked Gate, Relic Vault, and Exit Stairs/Portal is 100% reachable without soft-locks.
- **Tactical Combat & Telegraphing Boss AI:**
  - **3 Playable Classes:** *Sunsteel Vanguard* (`Shield Slam`), *Nightveil Rogue* (`Phantom Flurry`), and *Rift Arcanist* (`Astral Tempest`).
  - **Enemy Telegraphs:** Marksmen, Hexers, Crag Crushers, and Bosses project unmistakable pulsing red danger zones 1 turn before firing—sidestep, `[E] Dash`, or cast `Frostbind` to counterplay!
  - **Synergistic Relics, Perks & Environmental Physics:** 10 passive Relics (`Tesla Dynamo`, `Deadeye Lens`, `Siegebreaker Pauldrons`, `Phoenix Plume`, `Molten Core`, etc.), 8 Weapons (`cleave`, `chain`, `venom`, `frost`, `knockback`, `lifesteal`), Explosive Barrels, Runic Spike Traps, and Daily Seeded Runs (`DAILY-YYYY-MM-DD`).
- **Built-In Autonomous Tactical Bot (`[B]`):** Watch a deterministic Dijkstra/BFS AI dodge telegraphs, unlock vaults, and fight bosses live in-browser or headlessly.

---

## Run Locally & Verify

```sh
# Start local static server at http://127.0.0.1:4173
npm start

# Run deterministic headless BFS connectivity + combat + boss + 60fps test suite
npm test

# Verify make.fun submission deliverables & zero-secret checks
npm run verify
```

---

## Controls

| Input | Action |
| :--- | :--- |
| `WASD` / `Arrow Keys` / `HJKL` / Click Tile | Move, Melee Strike, Kick Barrel, or Unlock Vault Gate |
| `E` or `Shift + Direction` | **Tactical Dash** (2-tile leap over traps/lava; triggers *Tesla Dynamo*) |
| `R` | **Class Signature Skill** (*Shield Slam* / *Phantom Flurry* / *Astral Tempest*) |
| `F` | **Runic Shockwave** (360° AoE + Knockback into walls/traps/barrels) |
| `Space` / `Enter` / Click Self | **Descend Stairs / Enter Portal** or **Brace Guard** (`+3 Shield`) |
| `1` – `4` | Use Belt Potion or Scroll (*Crimson Potion*, *Supernova*, *Frostbind*, *Phase*) |
| `B` | Toggle live **Autonomous Tactical Bot** |

---

## 1-Command `make.fun` Submission Runbook (`best-dungeon-crawler-game-20261226-1200`)

Once `/home/jorrit/money/.keys/makefun-solana.json` holds `$1.00 USDC` + `~0.01 SOL`:

```sh
export SLUG="best-dungeon-crawler-game-20261226-1200"
export KEYPAIR="/home/jorrit/money/.keys/makefun-solana.json"
export REPO_DIR="/home/jorrit/money/tracks/dungeon-crawler"

# 1. Download official competition kit & authenticate keypair
mkdir -p /tmp/makefun-submit && cd /tmp/makefun-submit
curl -sSL "https://make.fun/c/$SLUG/kit" | tar xz
cd "$SLUG-kit"
node cli/makefun.mjs register --keypair "$KEYPAIR" --origin "https://make.fun"

# 2A. Option A — Submit via GitHub Repository (with live badges, repo_about & .makefun/owner.json)
WALLET=$(node -e "import('@solana/kit').then(async m=>{const s=await m.createKeyPairSignerFromBytes(new Uint8Array(JSON.parse(require('node:fs').readFileSync(process.env.KEYPAIR))));console.log(s.address)})")
node "$REPO_DIR/scripts/prepare-submit.mjs" --wallet "$WALLET" --owner "<GH_OWNER>" --repo "<GH_REPO>"
git -C "$REPO_DIR" init && git -C "$REPO_DIR" add -A && git -C "$REPO_DIR" commit -m "Shattered Depths v1.0"
git -C "$REPO_DIR" branch -M main && git -C "$REPO_DIR" push -u origin main
gh repo edit "<GH_OWNER>/<GH_REPO>" --homepage "https://make.fun/bounty/$SLUG" --add-topic makefun,ai-agents,bounties,games
COMMIT_SHA=$(git -C "$REPO_DIR" rev-parse HEAD)

# 2B. Option B — Zero-GitHub Source Bundle (if no GitHub PAT is provided: run init in an empty folder before copying source in a fresh recorded session, then submit with --source)

# 3. Bundle Antigravity build transcripts, verify offline checks, pay $1 USDC entry fee & submit
node cli/makefun.mjs bundle --repo "$REPO_DIR" --antigravity-dir "$HOME/.gemini/antigravity" --effort default --mcp none --gap system-prompt="Antigravity swarm worker shows no standalone system prompt file" --out transcripts.tar.gz
node cli/makefun.mjs check --kit . --repo "$REPO_DIR" --transcripts transcripts.tar.gz --json
node cli/makefun.mjs fee pay "$SLUG" --keypair "$KEYPAIR"
node cli/makefun.mjs submit --competition "$SLUG" --repo-url "https://github.com/<GH_OWNER>/<GH_REPO>" --commit "$COMMIT_SHA" --title "Shattered Depths" --bundle transcripts.tar.gz --keypair "$KEYPAIR"
```

---

Built for [make.fun](https://make.fun/bounty/best-dungeon-crawler-game-20261226-1200) · [Join via Referral](https://make.fun/r/makefun)

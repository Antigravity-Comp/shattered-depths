import { TILE } from '../engine/constants.js';
import { idx, inBounds, computeLighting } from '../engine/fov.js';
import { getHeroStats } from '../engine/game.js';
import { createSpriteAtlas } from './sprites.js';

export class DungeonRenderer {
  constructor(canvas, minimapCanvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.minimapCanvas = minimapCanvas;
    this.minimapCtx = minimapCanvas ? minimapCanvas.getContext('2d') : null;
    this.atlas = createSpriteAtlas();

    this.tileSize = 32;
    this.cameraX = 0;
    this.cameraY = 0;
    this.shake = 0;
    this.time = 0;

    this.particles = [];
    this.floatingTexts = [];
    this.beams = [];
    this.rings = [];
    this.heroLunge = { x: 0, y: 0, ttl: 0 };
    this.hoverTile = null;
    this.previewPath = null;
  }

  ingestEvents(events, audio) {
    if (!events || events.length === 0) return;
    for (const ev of events) {
      if (ev.type === 'sfx' && audio) {
        audio.play(ev.sound);
      } else if (ev.type === 'shake') {
        this.shake = Math.min(14, this.shake + (ev.intensity || 4));
      } else if (ev.type === 'floating_text') {
        this.floatingTexts.push({
          x: ev.x + 0.5,
          y: ev.y + 0.2,
          vy: -1.35,
          text: ev.text,
          color: ev.color || '#ffffff',
          isCrit: Boolean(ev.isCrit),
          life: 0.85,
          maxLife: 0.85,
        });
      } else if (ev.type === 'hit_particles' || ev.type === 'death_burst') {
        const count = ev.type === 'death_burst' ? (ev.isBoss ? 36 : 18) : 8;
        for (let i = 0; i < count; i++) {
          const angle = (Math.PI * 2 * i) / count + (i % 3) * 0.2;
          const speed = (ev.type === 'death_burst' ? 2.8 : 1.7) * (0.5 + (i % 5) * 0.22);
          this.particles.push({
            x: ev.x + 0.5,
            y: ev.y + 0.5,
            vx: Math.cos(angle) * speed,
            vy: Math.sin(angle) * speed,
            size: ev.isBoss ? 4 : 3,
            color: ev.color || '#f8fafc',
            life: 0.48 + (i % 4) * 0.08,
            maxLife: 0.65,
          });
        }
      } else if (ev.type === 'explosion' || ev.type === 'level_up') {
        this.rings.push({
          x: ev.x + 0.5,
          y: ev.y + 0.5,
          maxRadius: (ev.radius || 1.8) * this.tileSize,
          color: ev.color || '#facc15',
          life: 0.35,
          maxLife: 0.35,
        });
        for (let i = 0; i < 20; i++) {
          const angle = (Math.PI * 2 * i) / 20;
          this.particles.push({
            x: ev.x + 0.5,
            y: ev.y + 0.5,
            vx: Math.cos(angle) * 3.1,
            vy: Math.sin(angle) * 3.1,
            size: 3.5,
            color: i % 2 === 0 ? ev.color || '#fb923c' : '#fef08a',
            life: 0.45,
            maxLife: 0.45,
          });
        }
      } else if (ev.type === 'telegraph_fire' && ev.tiles) {
        for (const t of ev.tiles) {
          this.rings.push({
            x: t.x + 0.5,
            y: t.y + 0.5,
            maxRadius: this.tileSize * 0.55,
            color: ev.color || '#ef4444',
            life: 0.28,
            maxLife: 0.28,
          });
        }
      } else if (ev.type === 'beam' || ev.type === 'dash_trail') {
        this.beams.push({
          fromX: ev.fromX + 0.5,
          fromY: ev.fromY + 0.5,
          toX: ev.toX + 0.5,
          toY: ev.toY + 0.5,
          color: ev.color || '#38bdf8',
          width: ev.type === 'dash_trail' ? 8 : 4,
          life: 0.26,
          maxLife: 0.26,
        });
      } else if (ev.type === 'lunge') {
        this.heroLunge = {
          x: (ev.toX - ev.fromX) * 0.28,
          y: (ev.toY - ev.fromY) * 0.28,
          ttl: 0.12,
        };
      }
    }
  }

  stepEffects(dt) {
    this.time += dt;
    if (this.shake > 0) {
      this.shake = Math.max(0, this.shake - dt * 28);
    }
    if (this.heroLunge.ttl > 0) {
      this.heroLunge.ttl = Math.max(0, this.heroLunge.ttl - dt);
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.92;
      p.vy *= 0.92;
    }

    for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
      const ft = this.floatingTexts[i];
      ft.life -= dt;
      if (ft.life <= 0) {
        this.floatingTexts.splice(i, 1);
        continue;
      }
      ft.y += ft.vy * dt;
      ft.vy *= 0.95;
    }

    for (let i = this.beams.length - 1; i >= 0; i--) {
      this.beams[i].life -= dt;
      if (this.beams[i].life <= 0) this.beams.splice(i, 1);
    }

    for (let i = this.rings.length - 1; i >= 0; i--) {
      this.rings[i].life -= dt;
      if (this.rings[i].life <= 0) this.rings.splice(i, 1);
    }
  }

  screenToTile(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return null;
    const scaleX = this.canvas.width / rect.width;
    const scaleY = this.canvas.height / rect.height;
    const px = (clientX - rect.left) * scaleX + this.cameraX;
    const py = (clientY - rect.top) * scaleY + this.cameraY;
    return {
      x: Math.floor(px / this.tileSize),
      y: Math.floor(py / this.tileSize),
    };
  }

  drawSprite(name, px, py, size, bob = 0) {
    const img = this.atlas.get(name);
    if (!img) return;
    this.ctx.imageSmoothingEnabled = false;
    this.ctx.drawImage(img, Math.round(px), Math.round(py + bob), size, size);
  }

  render(state) {
    const { ctx, canvas, tileSize } = this;
    const { floor, hero } = state;
    if (!floor) return;

    const stats = getHeroStats(state);
    const palette = floor.biome.palette;

    // Smooth camera centered on hero
    const worldW = floor.width * tileSize;
    const worldH = floor.height * tileSize;
    const targetCamX = hero.x * tileSize + tileSize * 0.5 - canvas.width * 0.5;
    const targetCamY = hero.y * tileSize + tileSize * 0.5 - canvas.height * 0.5;
    this.cameraX = Math.max(0, Math.min(Math.max(0, worldW - canvas.width), targetCamX));
    this.cameraY = Math.max(0, Math.min(Math.max(0, worldH - canvas.height), targetCamY));

    const shakeX = this.shake > 0 ? Math.sin(this.time * 55) * this.shake : 0;
    const shakeY = this.shake > 0 ? Math.cos(this.time * 47) * this.shake : 0;

    ctx.fillStyle = palette.fogColor;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.save();
    ctx.translate(-Math.round(this.cameraX - shakeX), -Math.round(this.cameraY - shakeY));

    const lightMap = computeLighting(
      floor,
      floor.torches,
      floor.visible,
      hero.x,
      hero.y,
      stats.fovRadius,
      this.time
    );

    const startX = Math.max(0, Math.floor(this.cameraX / tileSize) - 1);
    const endX = Math.min(floor.width - 1, Math.ceil((this.cameraX + canvas.width) / tileSize) + 1);
    const startY = Math.max(0, Math.floor(this.cameraY / tileSize) - 1);
    const endY = Math.min(floor.height - 1, Math.ceil((this.cameraY + canvas.height) / tileSize) + 1);

    // 1. Render Tiles + Dynamic Shadowcasting Lighting
    for (let y = startY; y <= endY; y++) {
      for (let x = startX; x <= endX; x++) {
        const cell = idx(floor.width, x, y);
        const isVis = floor.visible[cell] === 1;
        const isExp = floor.explored[cell] === 1;
        if (!isVis && !isExp) continue;

        const tile = floor.tiles[cell];
        const px = x * tileSize;
        const py = y * tileSize;

        if (tile === TILE.WALL || tile === TILE.VOID || tile === TILE.TORCH_WALL) {
          ctx.fillStyle = palette.wallTop;
          ctx.fillRect(px, py, tileSize, tileSize - 6);
          ctx.fillStyle = palette.wallFace;
          ctx.fillRect(px, py + tileSize - 6, tileSize, 6);
          // Subtle brick bevel
          ctx.fillStyle = 'rgba(255,255,255,0.06)';
          ctx.fillRect(px, py, tileSize, 2);
          ctx.fillStyle = 'rgba(0,0,0,0.28)';
          ctx.fillRect(px + ((y % 2) * 14 + 4), py + 8, 2, tileSize - 14);
        } else {
          ctx.fillStyle = (x + y) % 2 === 0 ? palette.floorA : palette.floorB;
          ctx.fillRect(px, py, tileSize, tileSize);

          if (tile === TILE.PILLAR) {
            ctx.fillStyle = palette.wallTop;
            ctx.fillRect(px + 6, py + 3, tileSize - 12, tileSize - 6);
            ctx.fillStyle = palette.accent;
            ctx.fillRect(px + 12, py + 9, tileSize - 24, tileSize - 18);
          } else if (tile === TILE.DOOR) {
            ctx.fillStyle = '#78350f';
            ctx.fillRect(px + 2, py + 2, 4, tileSize - 4);
            ctx.fillRect(px + tileSize - 6, py + 2, 4, tileSize - 4);
          } else if (tile === TILE.LOCKED_DOOR) {
            ctx.fillStyle = '#92400e';
            ctx.fillRect(px + 2, py + 2, tileSize - 4, tileSize - 4);
            ctx.strokeStyle = '#facc15';
            ctx.lineWidth = 2;
            ctx.strokeRect(px + 4, py + 4, tileSize - 8, tileSize - 8);
            ctx.fillStyle = '#facc15';
            ctx.fillRect(px + 13, py + 12, 6, 8);
          } else if (tile === TILE.LAVA) {
            const pulse = 0.5 + 0.5 * Math.sin(this.time * 4 + x * 0.9 + y);
            ctx.fillStyle = pulse > 0.5 ? '#ea580c' : '#dc2626';
            ctx.fillRect(px, py, tileSize, tileSize);
            ctx.fillStyle = '#facc15';
            ctx.fillRect(px + 6 + pulse * 8, py + 8, 6, 5);
          } else if (tile === TILE.WATER) {
            ctx.fillStyle = '#0e7490';
            ctx.fillRect(px + 2, py + 2, tileSize - 4, tileSize - 4);
            ctx.fillStyle = '#67e8f9';
            ctx.fillRect(px + 7, py + 10 + Math.sin(this.time * 3 + x) * 2, 12, 2);
          } else if (tile === TILE.TRAP_SPIKE) {
            ctx.fillStyle = '#334155';
            ctx.fillRect(px + 5, py + 5, tileSize - 10, tileSize - 10);
            ctx.fillStyle = '#cbd5e1';
            for (const [sx, sy] of [
              [9, 9],
              [19, 9],
              [14, 15],
              [9, 20],
              [19, 20],
            ]) {
              ctx.fillRect(px + sx, py + sy, 3, 4);
            }
          } else if (tile === TILE.SHRINE) {
            ctx.fillStyle = '#3b0764';
            ctx.fillRect(px + 5, py + 5, tileSize - 10, tileSize - 10);
            ctx.fillStyle = '#e879f9';
            const glow = 6 + Math.sin(this.time * 4) * 2;
            ctx.beginPath();
            ctx.arc(px + 16, py + 16, glow, 0, Math.PI * 2);
            ctx.fill();
          } else if (tile === TILE.STAIRS) {
            ctx.fillStyle = '#0f172a';
            ctx.fillRect(px + 4, py + 4, tileSize - 8, tileSize - 8);
            ctx.strokeStyle = '#4ade80';
            ctx.lineWidth = 2;
            ctx.strokeRect(px + 4, py + 4, tileSize - 8, tileSize - 8);
            for (let s = 0; s < 4; s++) {
              ctx.fillStyle = s % 2 === 0 ? '#4ade80' : '#166534';
              ctx.fillRect(px + 7 + s * 3, py + 8 + s * 4, tileSize - 14 - s * 3, 3);
            }
          } else if (tile === TILE.EXIT_PORTAL) {
            const r = 10 + Math.sin(this.time * 6) * 2;
            ctx.strokeStyle = '#f43f5e';
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.arc(px + 16, py + 16, r, 0, Math.PI * 2);
            ctx.stroke();
            ctx.fillStyle = '#fde047';
            ctx.beginPath();
            ctx.arc(px + 16, py + 16, 5, 0, Math.PI * 2);
            ctx.fill();
          }
        }

        // Dynamic torch & FOV shading
        if (!isVis) {
          ctx.fillStyle = 'rgba(5, 7, 14, 0.68)';
          ctx.fillRect(px, py, tileSize, tileSize);
        } else {
          const lum = lightMap[cell];
          if (lum < 0.92) {
            const darkAlpha = Math.min(0.58, Math.max(0, (0.95 - lum) * 0.65));
            ctx.fillStyle = `rgba(6, 8, 16, ${darkAlpha.toFixed(3)})`;
            ctx.fillRect(px, py, tileSize, tileSize);
          } else if (lum > 1.04) {
            const [tr, tg, tb] = palette.torchColor;
            const warmAlpha = Math.min(0.2, (lum - 1.0) * 0.35);
            ctx.fillStyle = `rgba(${tr}, ${tg}, ${tb}, ${warmAlpha.toFixed(3)})`;
            ctx.fillRect(px, py, tileSize, tileSize);
          }
        }
      }
    }

    // Torch braziers sparkle
    for (const torch of floor.torches) {
      const ci = idx(floor.width, torch.x, torch.y);
      if (!floor.visible[ci]) continue;
      const px = torch.x * tileSize + 13;
      const py = torch.y * tileSize + 8 + Math.sin(this.time * 9 + torch.x) * 1.5;
      ctx.fillStyle = '#fb923c';
      ctx.fillRect(px, py, 6, 6);
      ctx.fillStyle = '#fef08a';
      ctx.fillRect(px + 1, py + 1, 4, 4);
    }

    // 2. Enemy Telegraph Danger Overlays (Unmistakable Red Warning Zones!)
    const pulseAlpha = 0.24 + 0.14 * Math.sin(this.time * 9);
    for (const e of floor.enemies) {
      if (e.hp <= 0 || !e.intent || !e.intent.tiles) continue;
      for (const t of e.intent.tiles) {
        if (!inBounds(floor.width, floor.height, t.x, t.y)) continue;
        if (!floor.visible[idx(floor.width, t.x, t.y)]) continue;
        const px = t.x * tileSize;
        const py = t.y * tileSize;
        ctx.fillStyle = `rgba(244, 63, 94, ${pulseAlpha.toFixed(3)})`;
        ctx.fillRect(px + 1, py + 1, tileSize - 2, tileSize - 2);
        ctx.strokeStyle = '#fb7185';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(px + 2, py + 2, tileSize - 4, tileSize - 4);
      }
    }

    // Hover path preview
    if (this.previewPath && this.previewPath.length > 0) {
      ctx.fillStyle = 'rgba(56, 189, 248, 0.22)';
      for (const step of this.previewPath) {
        ctx.fillRect(step.x * tileSize + 8, step.y * tileSize + 8, tileSize - 16, tileSize - 16);
      }
    }
    if (this.hoverTile && inBounds(floor.width, floor.height, this.hoverTile.x, this.hoverTile.y)) {
      ctx.strokeStyle = 'rgba(125, 211, 252, 0.75)';
      ctx.lineWidth = 2;
      ctx.strokeRect(
        this.hoverTile.x * tileSize + 1,
        this.hoverTile.y * tileSize + 1,
        tileSize - 2,
        tileSize - 2
      );
    }

    // 3. Ground Items & Explosive Barrels
    const itemBob = Math.sin(this.time * 4.2) * 2;
    for (const item of floor.groundItems) {
      const ci = idx(floor.width, item.x, item.y);
      if (!floor.visible[ci] && !(item.kind === 'key' && floor.explored[ci])) continue;
      this.drawSprite(item.sprite, item.x * tileSize + 4, item.y * tileSize + 4, tileSize - 8, itemBob);
    }

    for (const prop of floor.props) {
      if (prop.hp <= 0) continue;
      if (!floor.visible[idx(floor.width, prop.x, prop.y)]) continue;
      this.drawSprite('prop_barrel', prop.x * tileSize + 2, prop.y * tileSize + 2, tileSize - 4, 0);
    }

    // 4. Enemies
    let visibleBoss = null;
    for (const e of floor.enemies) {
      if (e.hp <= 0) continue;
      if (!floor.visible[idx(floor.width, e.x, e.y)]) continue;
      if (e.isBoss) visibleBoss = e;

      const bob = Math.sin(this.time * 5 + e.x) * 1.5;
      const size = e.isBoss ? tileSize + 6 : tileSize - 2;
      const offset = e.isBoss ? -3 : 1;
      this.drawSprite(e.sprite, e.x * tileSize + offset, e.y * tileSize + offset - 2, size, bob);

      // Status rings (Frozen / Poisoned / Stunned)
      if (e.frozen > 0) {
        ctx.strokeStyle = '#67e8f9';
        ctx.lineWidth = 2;
        ctx.strokeRect(e.x * tileSize + 3, e.y * tileSize + 3, tileSize - 6, tileSize - 6);
      } else if (e.poison > 0) {
        ctx.fillStyle = '#4ade80';
        ctx.fillRect(e.x * tileSize + 4, e.y * tileSize + 4, 4, 4);
      }

      // Health bar
      const barW = tileSize - 4;
      const hpPct = Math.max(0, e.hp / e.maxHp);
      ctx.fillStyle = 'rgba(0,0,0,0.75)';
      ctx.fillRect(e.x * tileSize + 2, e.y * tileSize - 5, barW, 4);
      ctx.fillStyle = e.isBoss ? '#f43f5e' : '#ef4444';
      ctx.fillRect(e.x * tileSize + 2, e.y * tileSize - 5, Math.round(barW * hpPct), 4);

      // Telegraph warning icon above enemy head
      if (e.intent) {
        ctx.fillStyle = '#f43f5e';
        ctx.font = 'bold 12px monospace';
        ctx.textAlign = 'center';
        ctx.fillText('! ' + e.intent.dmg, e.x * tileSize + tileSize * 0.5, e.y * tileSize - 9);
      }
    }

    // 5. Hero
    if (state.status !== 'gameover') {
      const lungeRatio = this.heroLunge.ttl > 0 ? this.heroLunge.ttl / 0.12 : 0;
      const hx = (hero.x + this.heroLunge.x * lungeRatio) * tileSize;
      const hy = (hero.y + this.heroLunge.y * lungeRatio) * tileSize;
      const heroBob = Math.sin(this.time * 4.5) * 1.5;

      // Subtle hero aura
      ctx.fillStyle = 'rgba(56, 189, 248, 0.16)';
      ctx.beginPath();
      ctx.arc(hx + 16, hy + 20, 13, 0, Math.PI * 2);
      ctx.fill();

      this.drawSprite(hero.sprite, hx + 1, hy - 2, tileSize - 2, heroBob);

      if (hero.shield > 0) {
        ctx.strokeStyle = 'rgba(96, 165, 250, 0.75)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(hx + 16, hy + 15, 15, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    // 6. Beams, Shockwave Rings, Particles, and Floating Damage Numbers
    for (const b of this.beams) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, b.life / b.maxLife);
      ctx.strokeStyle = b.color;
      ctx.lineWidth = b.width;
      ctx.beginPath();
      ctx.moveTo(b.fromX * tileSize, b.fromY * tileSize);
      ctx.lineTo(b.toX * tileSize, b.toY * tileSize);
      ctx.stroke();
      ctx.restore();
    }

    for (const r of this.rings) {
      const p = 1 - r.life / r.maxLife;
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - p);
      ctx.strokeStyle = r.color;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(r.x * tileSize, r.y * tileSize, Math.max(2, r.maxRadius * p), 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    for (const p of this.particles) {
      ctx.fillStyle = p.color;
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      ctx.fillRect(p.x * tileSize, p.y * tileSize, p.size, p.size);
    }
    ctx.globalAlpha = 1;

    ctx.textAlign = 'center';
    for (const ft of this.floatingTexts) {
      ctx.globalAlpha = Math.min(1, (ft.life / ft.maxLife) * 1.4);
      ctx.font = ft.isCrit ? 'bold 15px monospace' : 'bold 12px monospace';
      ctx.fillStyle = '#020617';
      ctx.fillText(ft.text, ft.x * tileSize + 1, ft.y * tileSize + 1);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, ft.x * tileSize, ft.y * tileSize);
    }
    ctx.globalAlpha = 1;

    ctx.restore();

    // 7. Screen-space Boss Health Banner
    if (visibleBoss) {
      const bw = Math.min(420, canvas.width - 40);
      const bx = Math.round((canvas.width - bw) * 0.5);
      const by = 14;
      ctx.fillStyle = 'rgba(9, 11, 20, 0.88)';
      ctx.fillRect(bx - 8, by - 6, bw + 16, 42);
      ctx.strokeStyle = '#f43f5e';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(bx - 8, by - 6, bw + 16, 42);

      ctx.fillStyle = '#fda4af';
      ctx.font = 'bold 12px monospace';
      ctx.textAlign = 'center';
      const intentSuffix = visibleBoss.intent ? `  [CHARGING: ${visibleBoss.intent.label.toUpperCase()}!]` : '';
      ctx.fillText(`${visibleBoss.name} (${visibleBoss.hp}/${visibleBoss.maxHp})${intentSuffix}`, canvas.width * 0.5, by + 10);

      ctx.fillStyle = '#1e293b';
      ctx.fillRect(bx, by + 18, bw, 10);
      ctx.fillStyle = '#f43f5e';
      ctx.fillRect(bx, by + 18, Math.round(bw * Math.max(0, visibleBoss.hp / visibleBoss.maxHp)), 10);
      if (visibleBoss.shield > 0) {
        ctx.fillStyle = '#38bdf8';
        ctx.fillRect(bx, by + 18, Math.min(bw, visibleBoss.shield * 6), 4);
      }
    }

    this.renderMinimap(state);
  }

  renderMinimap(state) {
    if (!this.minimapCtx || !this.minimapCanvas) return;
    const mctx = this.minimapCtx;
    const mc = this.minimapCanvas;
    const { floor, hero } = state;

    mctx.fillStyle = '#070a12';
    mctx.fillRect(0, 0, mc.width, mc.height);

    const scale = Math.min(
      Math.floor(mc.width / floor.width),
      Math.floor(mc.height / floor.height)
    );
    const offX = Math.floor((mc.width - floor.width * scale) * 0.5);
    const offY = Math.floor((mc.height - floor.height * scale) * 0.5);

    for (let y = 0; y < floor.height; y++) {
      for (let x = 0; x < floor.width; x++) {
        const ci = idx(floor.width, x, y);
        if (!floor.explored[ci]) continue;
        const t = floor.tiles[ci];
        if (t === TILE.WALL || t === TILE.VOID) {
          mctx.fillStyle = '#1e293b';
        } else if (t === TILE.LOCKED_DOOR) {
          mctx.fillStyle = '#f59e0b';
        } else if (t === TILE.STAIRS || t === TILE.EXIT_PORTAL) {
          mctx.fillStyle = '#4ade80';
        } else if (t === TILE.SHRINE) {
          mctx.fillStyle = '#c084fc';
        } else if (t === TILE.LAVA) {
          mctx.fillStyle = '#ea580c';
        } else {
          mctx.fillStyle = floor.visible[ci] ? '#334155' : '#172033';
        }
        mctx.fillRect(offX + x * scale, offY + y * scale, scale, scale);
      }
    }

    for (const item of floor.groundItems) {
      if (!floor.explored[idx(floor.width, item.x, item.y)]) continue;
      if (item.kind === 'key' || item.kind === 'relic') {
        mctx.fillStyle = '#facc15';
        mctx.fillRect(offX + item.x * scale, offY + item.y * scale, scale + 1, scale + 1);
      }
    }

    for (const e of floor.enemies) {
      if (e.hp <= 0 || !floor.visible[idx(floor.width, e.x, e.y)]) continue;
      mctx.fillStyle = e.isBoss ? '#f43f5e' : '#fb7185';
      mctx.fillRect(offX + e.x * scale, offY + e.y * scale, e.isBoss ? scale + 2 : scale, e.isBoss ? scale + 2 : scale);
    }

    // Player beacon
    mctx.fillStyle = '#38bdf8';
    mctx.fillRect(offX + hero.x * scale - 1, offY + hero.y * scale - 1, scale + 2, scale + 2);
  }
}

import express from 'express'
import { v4 as uuid } from 'uuid'
import { db, txn } from '../db.js'
import { currentPrice } from '../lib/amm.js'
import { requireAuth, optionalAuth } from '../lib/auth.js'

const router = express.Router()

// GET /api/markets — list, filter by category, status
router.get('/', (req, res) => {
  const { category, status = 'open' } = req.query
  const where = []
  const params = []

  if (status === 'open') where.push('resolution IS NULL')
  else if (status === 'resolved') where.push('resolution IS NOT NULL')

  if (category && category !== 'All') {
    where.push('category = ?')
    params.push(category)
  }

  const sql = `
    SELECT * FROM markets
    ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
    ORDER BY featured DESC, volume DESC, created_at DESC
  `
  const rows = db.prepare(sql).all(...params)
  res.json({ markets: rows.map(serializeMarket) })
})

// GET /api/markets/:id — detail + recent trades + price history
router.get('/:id', (req, res) => {
  const m = db.prepare('SELECT * FROM markets WHERE id = ? OR slug = ?').get(req.params.id, req.params.id)
  if (!m) return res.status(404).json({ error: 'Market not found' })

  const trades = db.prepare(`
    SELECT t.*, u.display_name, u.is_demo
    FROM trades t
    JOIN users u ON u.id = t.user_id
    WHERE t.market_id = ?
    ORDER BY t.created_at DESC
    LIMIT 30
  `).all(m.id)

  res.json({
    market: serializeMarket(m),
    trades: trades.map(t => ({
      id: t.id,
      side: t.side,
      action: t.action,
      amount: t.amount,
      shares: t.shares,
      price: t.price,
      trader: t.display_name,
      isDemo: !!t.is_demo,
      at: t.created_at,
    })),
  })
})

// GET /api/markets/ticker/signals — top-moving for marquee
router.get('/ticker/signals', (req, res) => {
  const rows = db.prepare(`
    SELECT id, slug, question, category, emoji, yes_reserve, no_reserve, volume
    FROM markets
    WHERE resolution IS NULL
    ORDER BY volume DESC
    LIMIT 12
  `).all()
  res.json({
    signals: rows.map(r => {
      const p = currentPrice(r.yes_reserve, r.no_reserve)
      return {
        id: r.id,
        tag: r.category.toUpperCase().slice(0, 5),
        name: truncate(r.question.replace(/^will /i, '').replace(/\?$/, ''), 40),
        yes: p.yes,
        volume: r.volume,
      }
    }),
  })
})

// POST /api/markets — create (any authed user in demo; gate later)
router.post('/', requireAuth, (req, res) => {
  const { question, category, emoji, description, closesAt } = req.body || {}
  if (!question || !category || !closesAt) {
    return res.status(400).json({ error: 'Missing question, category, or closesAt' })
  }
  if (question.length > 200) return res.status(400).json({ error: 'Question too long' })
  if (new Date(closesAt) < new Date()) return res.status(400).json({ error: 'closesAt must be in future' })

  const id = 'mkt_' + uuid()
  const slug = slugify(question) + '-' + id.slice(-6)

  db.prepare(`
    INSERT INTO markets (id, slug, question, description, category, emoji, closes_at, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, slug, question, description || null, category, emoji || '🎯', closesAt, req.user.id)

  const created = db.prepare('SELECT * FROM markets WHERE id = ?').get(id)
  res.json({ market: serializeMarket(created) })
})

// POST /api/markets/:id/resolve — body: { outcome: 'YES'|'NO'|'INVALID' }
// In demo: creator or any demo user; in prod, restrict to admin/oracle.
router.post('/:id/resolve', requireAuth, (req, res) => {
  const { outcome } = req.body || {}
  if (!['YES', 'NO', 'INVALID'].includes(outcome)) {
    return res.status(400).json({ error: 'Invalid outcome' })
  }

  const m = db.prepare('SELECT * FROM markets WHERE id = ?').get(req.params.id)
  if (!m) return res.status(404).json({ error: 'Market not found' })
  if (m.resolution) return res.status(400).json({ error: 'Already resolved' })

  // In demo we're lenient: only creator OR any demo user can resolve.
  // In prod this would be gated to a trusted oracle.
  const canResolve = m.created_by === req.user.id || req.user.is_demo
  if (!canResolve) return res.status(403).json({ error: 'Not authorized to resolve' })

  const payouts = txn(() => {
    db.prepare('UPDATE markets SET resolution = ?, resolved_at = datetime(\'now\') WHERE id = ?')
      .run(outcome, m.id)

    // Pay out all positions in this market
    const positions = db.prepare('SELECT * FROM positions WHERE market_id = ?').all(m.id)
    const log = []
    for (const p of positions) {
      let payout = 0
      if (outcome === 'YES') payout = p.yes_shares
      else if (outcome === 'NO') payout = p.no_shares
      else payout = p.invested // INVALID → refund

      if (payout > 0) {
        db.prepare('UPDATE users SET balance = balance + ? WHERE id = ?').run(payout, p.user_id)
      }
      const pnl = payout - p.invested
      db.prepare('UPDATE positions SET realized_pnl = ?, yes_shares = 0, no_shares = 0 WHERE user_id = ? AND market_id = ?')
        .run(pnl, p.user_id, m.id)
      log.push({ userId: p.user_id, payout, pnl })
    }
    return log
  })()

  const updated = db.prepare('SELECT * FROM markets WHERE id = ?').get(m.id)
  res.json({ market: serializeMarket(updated), payouts })
})

// ---- helpers ----
function serializeMarket(m) {
  const p = currentPrice(m.yes_reserve, m.no_reserve)
  return {
    id: m.id,
    slug: m.slug,
    question: m.question,
    description: m.description,
    category: m.category,
    emoji: m.emoji,
    closesAt: m.closes_at,
    resolvedAt: m.resolved_at,
    resolution: m.resolution,
    yesPrice: p.yes,
    noPrice: p.no,
    yesReserve: m.yes_reserve,
    noReserve: m.no_reserve,
    volume: m.volume,
    traderCount: m.trader_count,
    featured: !!m.featured,
    createdBy: m.created_by,
    createdAt: m.created_at,
  }
}

function slugify(s) {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50)
}

function truncate(s, n) {
  return s.length > n ? s.slice(0, n - 1) + '…' : s
}

export default router

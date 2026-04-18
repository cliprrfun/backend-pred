import express from 'express'
import { db } from '../db.js'
import { requireAuth } from '../lib/auth.js'
import { currentPrice, positionValue } from '../lib/amm.js'

const router = express.Router()

const FAUCET_AMOUNT = Number(process.env.DEMO_FAUCET_AMOUNT || 10000)
const FAUCET_COOLDOWN_HOURS = Number(process.env.DEMO_FAUCET_COOLDOWN_HOURS || 6)

// GET /api/me/portfolio — active positions with mark-to-market value
router.get('/portfolio', requireAuth, (req, res) => {
  const rows = db.prepare(`
    SELECT p.*, m.question, m.category, m.emoji, m.resolution,
           m.yes_reserve, m.no_reserve, m.closes_at, m.slug, m.id AS market_id_x
    FROM positions p
    JOIN markets m ON m.id = p.market_id
    WHERE p.user_id = ? AND (p.yes_shares > 0 OR p.no_shares > 0 OR p.realized_pnl != 0)
    ORDER BY p.updated_at DESC
  `).all(req.user.id)

  let totalValue = 0
  let totalInvested = 0
  let totalRealized = 0

  const positions = rows.map(p => {
    const price = currentPrice(p.yes_reserve, p.no_reserve)
    const currentValue = p.resolution
      ? 0  // resolved positions are cleared; realized_pnl holds the truth
      : positionValue(p.yes_shares, p.no_shares, p.yes_reserve, p.no_reserve)
    const unrealizedPnl = currentValue - p.invested
    totalValue += currentValue
    totalInvested += p.invested
    totalRealized += p.realized_pnl

    return {
      marketId: p.market_id,
      marketSlug: p.slug,
      question: p.question,
      category: p.category,
      emoji: p.emoji,
      yesShares: p.yes_shares,
      noShares: p.no_shares,
      invested: p.invested,
      currentValue,
      unrealizedPnl,
      realizedPnl: p.realized_pnl,
      yesPrice: price.yes,
      noPrice: price.no,
      resolution: p.resolution,
      closesAt: p.closes_at,
    }
  })

  res.json({
    balance: req.user.balance,
    positions,
    totals: {
      balance: req.user.balance,
      openValue: totalValue,
      openInvested: totalInvested,
      unrealizedPnl: totalValue - totalInvested,
      realizedPnl: totalRealized,
      netWorth: req.user.balance + totalValue,
    },
  })
})

// GET /api/me/trades — recent trade history
router.get('/trades', requireAuth, (req, res) => {
  const rows = db.prepare(`
    SELECT t.*, m.question, m.emoji, m.category
    FROM trades t
    JOIN markets m ON m.id = t.market_id
    WHERE t.user_id = ?
    ORDER BY t.created_at DESC
    LIMIT 50
  `).all(req.user.id)

  res.json({
    trades: rows.map(t => ({
      id: t.id,
      marketId: t.market_id,
      question: t.question,
      emoji: t.emoji,
      category: t.category,
      side: t.side,
      action: t.action,
      amount: t.amount,
      shares: t.shares,
      price: t.price,
      at: t.created_at,
    })),
  })
})

// POST /api/me/faucet — demo users only, cooldown
router.post('/faucet', requireAuth, (req, res) => {
  if (!req.user.is_demo) {
    return res.status(403).json({ error: 'Faucet is demo-only. Real accounts use on-chain deposits.' })
  }

  const last = req.user.last_faucet_at ? new Date(req.user.last_faucet_at).getTime() : 0
  const elapsed = (Date.now() - last) / (1000 * 3600)
  if (elapsed < FAUCET_COOLDOWN_HOURS) {
    const wait = FAUCET_COOLDOWN_HOURS - elapsed
    return res.status(429).json({
      error: `Faucet cooldown. Try again in ${wait.toFixed(1)}h`,
      cooldownRemaining: wait,
    })
  }

  db.prepare(`
    UPDATE users
    SET balance = balance + ?, last_faucet_at = datetime('now')
    WHERE id = ?
  `).run(FAUCET_AMOUNT, req.user.id)

  const updated = db.prepare('SELECT balance FROM users WHERE id = ?').get(req.user.id)
  res.json({ balance: updated.balance, received: FAUCET_AMOUNT })
})

export default router
